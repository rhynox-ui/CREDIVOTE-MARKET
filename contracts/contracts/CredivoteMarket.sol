// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @dev The parts used of Gnosis Conditional Tokens, the contract Polymarket keeps its users' money in.
interface IConditionalTokens {
    function prepareCondition(address oracle, bytes32 questionId, uint256 outcomeSlotCount) external;
    function reportPayouts(bytes32 questionId, uint256[] calldata payouts) external;
    function splitPosition(IERC20 collateral, bytes32 parent, bytes32 conditionId, uint256[] calldata partition, uint256 amount) external;
    function mergePositions(IERC20 collateral, bytes32 parent, bytes32 conditionId, uint256[] calldata partition, uint256 amount) external;
    function redeemPositions(IERC20 collateral, bytes32 parent, bytes32 conditionId, uint256[] calldata indexSets) external;
    function getOutcomeSlotCount(bytes32 conditionId) external view returns (uint256);
    function getConditionId(address oracle, bytes32 questionId, uint256 outcomeSlotCount) external pure returns (bytes32);
    function getCollectionId(bytes32 parent, bytes32 conditionId, uint256 indexSet) external view returns (bytes32);
    function getPositionId(IERC20 collateral, bytes32 collectionId) external pure returns (uint256);
    function balanceOf(address owner, uint256 id) external view returns (uint256);
    function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes calldata data) external;
}

/// @title Credivote Market
/// @notice Yes/No questions traded in USDC. The money is kept in Gnosis Conditional Tokens (the vault), the same
/// audited contract Polymarket uses, and the shares are its tokens, held in each person's own wallet. One Yes plus one
/// No is always 1 USDC in the vault. This contract only runs the price pool, the results and the fees.
///  - Nobody can take shares or their USDC from a person's wallet or the vault, this contract included.
///  - Only wallets the owner lists can open a question.
///  - Two approvers must agree on a result. Anyone may then object for 24 hours, with a deposit.
///  - If no result comes within 30 days of closing, anyone can void the question and every share pays 0.50.
contract CredivoteMarket is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint8 public constant NONE = 0;
    uint8 public constant YES = 1;
    uint8 public constant NO = 2;
    uint8 public constant VOID = 3;

    uint256 public constant APPROVALS = 2;
    uint256 public constant OBJECTION_TIME = 24 hours;
    uint256 public constant APPROVER_DELAY = 48 hours; // a newly added approver has to wait this long
    uint256 public constant STUCK_TIME = 30 days;
    uint256 public constant MAX_FEE_RATE = 1000; // 10% x price x (1 - price): at most 2.5 cents a share
    uint256 public constant MIN_SEED = 1e6;
    uint256 private constant BPS = 10_000;

    struct Market {
        bytes32 conditionId; // the question in the vault
        uint256 yesId;      // its two share tokens
        uint256 noId;
        bytes32 ref;        // keccak256 of the question and its rules, as shown on the site
        address creator;
        uint64 closeTime;
        uint16 feeRate;     // basis points in: fee = shares x rate x price x (1 - price)
        uint8 proposed;     // result the approvers agreed on
        uint8 round;        // 0, or 1 after an objection
        uint8 first;        // result before an objection
        bool settled;       // result written to the vault and the pool cashed in
        uint64 readyAt;     // when the result becomes final
        address objector;
        uint128 yes;        // pool reserves
        uint128 no;
        uint128 sets;       // USDC that came into the vault through this contract and has not left through it
        uint128 volume;
        uint128 fees;
        uint128 seedLeft;   // the pool's payout, waiting for the creator
    }

    struct NewMarket {
        bytes32 ref;
        uint64 closeTime;
        uint16 feeRate;
        uint128 seed;       // USDC paid in
        uint16 start;       // chance of Yes to open at, in basis points
    }

    IERC20 public immutable usdc;
    IConditionalTokens public immutable vault;
    address public treasury;
    bool public paused;          // stops new questions and buying; selling and claiming always work
    uint128 public marketCap;    // most USDC one question may hold
    uint128 public objectionDeposit;
    uint256 public feesReady;    // collected and not yet sent to the treasury

    Market[] private _markets;
    mapping(address => bool) public isCreator;
    mapping(address => uint64) public approverFrom; // 0 = not an approver
    address[] private _approvers;
    mapping(uint256 => mapping(uint8 => mapping(address => uint8))) public voteOf; // id, round, approver

    event Created(uint256 indexed id, bytes32 indexed ref, address indexed creator, uint64 closeTime, uint16 feeRate, uint128 seed, uint16 start);
    event Trade(uint256 indexed id, address indexed user, bool yes, bool buy, uint256 usdcAmount, uint256 shares, uint256 fee, uint128 poolYes, uint128 poolNo);
    event ClosedEarly(uint256 indexed id, uint64 closeTime);
    event Voted(uint256 indexed id, address indexed approver, uint8 result, uint8 round);
    event Proposed(uint256 indexed id, uint8 result, uint64 readyAt);
    event Objected(uint256 indexed id, address indexed by, uint256 deposit);
    event ObjectionSettled(uint256 indexed id, address indexed by, bool returned);
    event Voided(uint256 indexed id);
    event Claimed(uint256 indexed id, address indexed user, uint256 amount);
    event Settled(uint256 indexed id, uint8 result);
    event SeedReturned(uint256 indexed id, address indexed creator, uint256 amount);
    event CreatorSet(address indexed account, bool allowed);
    event ApproverSet(address indexed account, uint64 activeFrom);
    event TreasurySet(address treasury);
    event PausedSet(bool paused);
    event LimitsSet(uint128 marketCap, uint128 objectionDeposit);
    event FeesSent(address indexed treasury, uint256 amount);

    error NotAllowed();
    error BadInput();
    error Closed();
    error NotClosed();
    error IsPaused();
    error OverCap();
    error Slippage();
    error Expired();
    error NotFinal();
    error Nothing();
    error AlreadyDecided();

    constructor(IERC20 usdc_, IConditionalTokens vault_, address owner_, address treasury_, address[] memory approvers, uint128 marketCap_, uint128 objectionDeposit_) Ownable(owner_) {
        if (address(usdc_).code.length == 0 || address(vault_).code.length == 0 || treasury_ == address(0) || approvers.length < APPROVALS || approvers.length > 20) revert BadInput();
        usdc = usdc_;
        vault = vault_;
        treasury = treasury_;
        marketCap = marketCap_;
        objectionDeposit = objectionDeposit_;
        for (uint256 i; i < approvers.length; ++i) {
            address a = approvers[i];
            if (a == address(0) || approverFrom[a] != 0) revert BadInput();
            approverFrom[a] = uint64(block.timestamp);
            _approvers.push(a);
            emit ApproverSet(a, uint64(block.timestamp));
        }
        isCreator[owner_] = true;
        emit CreatorSet(owner_, true);
    }

    // ---------------------------------------------------------------- questions

    /// @notice Opens questions. The caller pays each one's seed, which sets the depth of its pool.
    /// The seed is at risk: it pays the traders who turn out to be right. What is left comes back at the end.
    function create(NewMarket[] calldata list) external nonReentrant returns (uint256 firstId) {
        if (!isCreator[msg.sender]) revert NotAllowed();
        if (paused) revert IsPaused();
        if (list.length == 0) revert BadInput();
        firstId = _markets.length;
        uint256 total;
        for (uint256 i; i < list.length; ++i) {
            if (list[i].seed > marketCap) revert OverCap();
            total += list[i].seed;
        }
        usdc.safeTransferFrom(msg.sender, address(this), total);
        usdc.forceApprove(address(vault), total);
        for (uint256 i; i < list.length; ++i) {
            NewMarket calldata m = list[i];
            if (m.closeTime <= block.timestamp || m.feeRate > MAX_FEE_RATE || m.seed < MIN_SEED || m.ref == 0 || m.start < 100 || m.start > 9900) revert BadInput();
            Market storage s = _markets.push();
            s.ref = m.ref;
            s.creator = msg.sender;
            s.closeTime = m.closeTime;
            s.feeRate = m.feeRate;
            // One side of the pool is smaller so that the price opens at `start`. The creator keeps the shares left over.
            bool low = m.start <= 5000;
            uint256 small = low ? Math.mulDiv(m.seed, m.start, BPS - m.start) : Math.mulDiv(m.seed, BPS - m.start, m.start);
            (s.yes, s.no) = low ? (m.seed, uint128(small)) : (uint128(small), m.seed);
            s.sets = m.seed;
            _prepare(s, firstId + i);
            vault.splitPosition(usdc, 0, s.conditionId, _both(), m.seed);
            if (small < m.seed) vault.safeTransferFrom(address(this), msg.sender, low ? s.noId : s.yesId, m.seed - small, "");
            emit Created(firstId + i, m.ref, msg.sender, m.closeTime, m.feeRate, m.seed, m.start);
        }
    }

    function _prepare(Market storage s, uint256 id) private {
        bytes32 c = vault.getConditionId(address(this), bytes32(id), 2);
        // Anyone may prepare it before us. It is then exactly the same condition, so it can't be used to block a question.
        if (vault.getOutcomeSlotCount(c) == 0) vault.prepareCondition(address(this), bytes32(id), 2);
        s.conditionId = c;
        s.yesId = vault.getPositionId(usdc, vault.getCollectionId(0, c, 1));
        s.noId = vault.getPositionId(usdc, vault.getCollectionId(0, c, 2));
    }

    /// @notice Stops trading now, for a question decided before its closing time. It can never be reopened or extended.
    function closeEarly(uint256[] calldata ids) external {
        for (uint256 i; i < ids.length; ++i) {
            Market storage m = _markets[ids[i]];
            if (msg.sender != owner() && msg.sender != m.creator) revert NotAllowed();
            if (block.timestamp >= m.closeTime) revert Closed();
            m.closeTime = uint64(block.timestamp);
            emit ClosedEarly(ids[i], m.closeTime);
        }
    }

    // ---------------------------------------------------------------- trading

    /// @notice Spends exactly `amount` USDC, fee included. The shares go straight to the caller's wallet.
    function buy(uint256 id, bool yes, uint256 amount, uint256 minShares, uint256 deadline) external nonReentrant returns (uint256 shares) {
        if (paused) revert IsPaused();
        Market storage m = _open(id, deadline);
        uint256 fee;
        (shares, fee) = _quoteBuy(m, yes, amount);
        if (shares == 0 || shares < minShares) revert Slippage();
        uint256 net = amount - fee;
        if (m.sets + net > marketCap) revert OverCap();
        if (yes) {
            m.yes = _u128(m.yes + net - shares);
            m.no = _u128(m.no + net);
        } else {
            m.no = _u128(m.no + net - shares);
            m.yes = _u128(m.yes + net);
        }
        m.sets = _u128(m.sets + net);
        _count(m, amount, fee);
        emit Trade(id, msg.sender, yes, true, amount, shares, fee, m.yes, m.no);
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        usdc.forceApprove(address(vault), net);
        vault.splitPosition(usdc, 0, m.conditionId, _both(), net);
        vault.safeTransferFrom(address(this), msg.sender, yes ? m.yesId : m.noId, shares, "");
    }

    /// @notice Selling: the holder sends shares here with `data` = abi.encode(id, minAmount, deadline), in one transaction
    /// and without giving this contract any permission over their wallet. Works while buying is paused.
    /// If anything is wrong the whole transfer is undone and the shares stay where they were.
    function onERC1155Received(address, address from, uint256 token, uint256 shares, bytes calldata data) external nonReentrant returns (bytes4) {
        if (msg.sender != address(vault) || data.length != 96) revert NotAllowed();
        (uint256 id, uint256 minAmount, uint256 deadline) = abi.decode(data, (uint256, uint256, uint256));
        _sell(id, from, token, shares, minAmount, deadline);
        return this.onERC1155Received.selector;
    }

    function _sell(uint256 id, address user, uint256 token, uint256 shares, uint256 minAmount, uint256 deadline) private {
        Market storage m = _open(id, deadline);
        bool yes = token == m.yesId;
        if (!yes && token != m.noId) revert BadInput();
        (uint256 amount, uint256 fee) = _quoteSell(m, yes, shares);
        if (amount == 0 || amount < minAmount) revert Slippage();
        uint256 gross = amount + fee;
        if (yes) {
            m.yes = _u128(m.yes + shares - gross);
            m.no = _u128(m.no - gross);
        } else {
            m.no = _u128(m.no + shares - gross);
            m.yes = _u128(m.yes - gross);
        }
        // Shares can also be made in the vault directly, so more may leave through here than came in.
        m.sets = gross < m.sets ? _u128(m.sets - gross) : 0;
        _count(m, gross, fee);
        emit Trade(id, user, yes, false, amount, shares, fee, m.yes, m.no);
        vault.mergePositions(usdc, 0, m.conditionId, _both(), gross);
        usdc.safeTransfer(user, amount);
    }

    function quoteBuy(uint256 id, bool yes, uint256 amount) external view returns (uint256 shares, uint256 fee) {
        return _quoteBuy(_markets[id], yes, amount);
    }

    function quoteSell(uint256 id, bool yes, uint256 shares) external view returns (uint256 amount, uint256 fee) {
        return _quoteSell(_markets[id], yes, shares);
    }

    // ---------------------------------------------------------------- results

    /// @notice An approver's answer for closed questions. Two equal answers propose the result.
    function vote(uint256[] calldata ids, uint8[] calldata results) external nonReentrant {
        uint64 from = approverFrom[msg.sender];
        if (from == 0 || block.timestamp < from) revert NotAllowed();
        if (ids.length != results.length || ids.length == 0) revert BadInput();
        for (uint256 i; i < ids.length; ++i) _vote(ids[i], results[i]);
    }

    function _vote(uint256 id, uint8 result) private {
        Market storage m = _markets[id];
        if (result == NONE || result > VOID) revert BadInput();
        if (block.timestamp < m.closeTime) revert NotClosed();
        if (m.proposed != NONE) revert AlreadyDecided();
        uint8 round = m.round;
        voteOf[id][round][msg.sender] = result;
        emit Voted(id, msg.sender, result, round);
        // Counted fresh, so the vote of someone who has since been removed is worth nothing.
        uint256 agreed;
        for (uint256 i; i < _approvers.length; ++i) {
            address a = _approvers[i];
            if (voteOf[id][round][a] == result && block.timestamp >= approverFrom[a]) ++agreed;
        }
        if (agreed < APPROVALS) return;
        m.proposed = result;
        m.readyAt = round == 0 ? uint64(block.timestamp + OBJECTION_TIME) : uint64(block.timestamp);
        emit Proposed(id, result, m.readyAt);
        // The objector was right if the second look gives another answer than the first.
        if (round == 1) _settleObjection(id, m, result != m.first);
    }

    /// @notice Anyone may object once within 24 hours. The approvers then decide again, and that answer is final.
    /// The deposit comes back if the result changes.
    function object(uint256 id) external nonReentrant {
        Market storage m = _markets[id];
        if (m.proposed == NONE || m.round != 0) revert AlreadyDecided();
        if (block.timestamp >= m.readyAt) revert Expired();
        uint256 deposit = objectionDeposit;
        m.round = 1;
        m.first = m.proposed;
        m.proposed = NONE;
        m.readyAt = 0;
        m.objector = msg.sender;
        _deposits[id] = deposit;
        if (deposit != 0) usdc.safeTransferFrom(msg.sender, address(this), deposit);
        emit Objected(id, msg.sender, deposit);
    }

    mapping(uint256 => uint256) private _deposits;

    function _settleObjection(uint256 id, Market storage m, bool giveBack) private {
        uint256 deposit = _deposits[id];
        if (deposit == 0) return;
        _deposits[id] = 0;
        address by = m.objector;
        // Credited, not sent: a wallet USDC refuses to pay must not be able to block the result.
        if (giveBack) refunds[by] += deposit;
        else feesReady += deposit;
        emit ObjectionSettled(id, by, giveBack);
    }

    mapping(address => uint256) public refunds;

    function takeRefund() external nonReentrant {
        uint256 amount = refunds[msg.sender];
        if (amount == 0) revert Nothing();
        refunds[msg.sender] = 0;
        usdc.safeTransfer(msg.sender, amount);
    }

    /// @notice No result 30 days after closing: anyone can end it, and every share pays 0.50.
    function voidStuck(uint256 id) external nonReentrant {
        Market storage m = _markets[id];
        if (m.proposed != NONE) revert AlreadyDecided();
        if (block.timestamp < uint256(m.closeTime) + STUCK_TIME) revert NotClosed();
        m.proposed = VOID;
        m.readyAt = uint64(block.timestamp);
        _settleObjection(id, m, true);
        emit Voided(id);
    }

    /// @return NONE until the result is final.
    function finalResult(uint256 id) public view returns (uint8) {
        Market storage m = _markets[id];
        return m.proposed != NONE && block.timestamp >= m.readyAt ? m.proposed : NONE;
    }

    /// @notice Writes the final result to the vault. After this every holder can also collect from the vault itself
    /// (redeemPositions), with no help from this contract. Anyone may call it.
    function settle(uint256[] calldata ids) external nonReentrant {
        for (uint256 i; i < ids.length; ++i) _settle(ids[i]);
    }

    /// @notice Collecting: the holder sends their shares here with `data` = abi.encode(ids), one question per token, and is
    /// paid in the same transaction. Shares made by this contract come in through here too, with no data.
    function onERC1155BatchReceived(address operator, address from, uint256[] calldata tokens, uint256[] calldata, bytes calldata data) external returns (bytes4) {
        if (msg.sender != address(vault)) revert NotAllowed();
        if (operator != address(this)) _collect(from, tokens, data);
        return this.onERC1155BatchReceived.selector;
    }

    function _collect(address user, uint256[] calldata tokens, bytes calldata data) private nonReentrant {
        if (data.length < 64) revert NotAllowed();
        uint256[] memory ids = abi.decode(data, (uint256[]));
        if (ids.length != tokens.length) revert BadInput();
        uint256 total;
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            // A share sent with the wrong question would be lost, so the whole transfer is refused.
            if (tokens[i] != _markets[id].yesId && tokens[i] != _markets[id].noId) revert BadInput();
            uint256 amount = _settle(id);
            total += amount;
            emit Claimed(id, user, amount);
        }
        if (total == 0) revert Nothing();
        usdc.safeTransfer(user, total);
    }

    /// @dev Cashes in every share of the question this contract holds. What is above the pool's own part belongs to
    /// the person who just sent shares in.
    function _settle(uint256 id) private returns (uint256 extra) {
        Market storage m = _markets[id];
        uint8 result = finalResult(id);
        if (result == NONE) revert NotFinal();
        bool settled = m.settled;
        if (!settled) {
            m.settled = true;
            uint256[] memory payouts = new uint256[](2);
            payouts[0] = result == NO ? 0 : 1;
            payouts[1] = result == YES ? 0 : 1;
            vault.reportPayouts(bytes32(id), payouts);
            emit Settled(id, result);
        }
        uint256 before = usdc.balanceOf(address(this));
        vault.redeemPositions(usdc, 0, m.conditionId, _both());
        extra = usdc.balanceOf(address(this)) - before;
        if (!settled) {
            uint256 pool = result == YES ? m.yes : result == NO ? m.no : uint256(m.yes / 2) + m.no / 2;
            m.seedLeft = _u128(pool);
            extra -= pool;
        }
    }

    /// @notice Sends what is left in the pool back to the creator. Anyone may call it.
    function returnSeed(uint256 id) external nonReentrant {
        Market storage m = _markets[id];
        if (!m.settled) _settle(id);
        uint256 amount = m.seedLeft;
        if (amount == 0) revert Nothing();
        m.seedLeft = 0;
        emit SeedReturned(id, m.creator, amount);
        usdc.safeTransfer(m.creator, amount);
    }

    // ---------------------------------------------------------------- owner

    function setCreator(address account, bool allowed) external onlyOwner {
        if (account == address(0)) revert BadInput();
        isCreator[account] = allowed;
        emit CreatorSet(account, allowed);
    }

    /// @notice A new approver can vote after 48 hours, so nobody can be slipped in to decide a result.
    function setApprover(address account, bool allowed) external onlyOwner {
        if (account == address(0)) revert BadInput();
        if (allowed && approverFrom[account] != 0) revert BadInput();
        uint64 from = allowed ? uint64(block.timestamp + APPROVER_DELAY) : 0;
        if (allowed) {
            if (_approvers.length >= 20) revert BadInput();
            _approvers.push(account);
        } else {
            for (uint256 i; i < _approvers.length; ++i) {
                if (_approvers[i] != account) continue;
                _approvers[i] = _approvers[_approvers.length - 1];
                _approvers.pop();
                break;
            }
        }
        approverFrom[account] = from;
        emit ApproverSet(account, from);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert BadInput();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    function setPaused(bool paused_) external onlyOwner {
        paused = paused_;
        emit PausedSet(paused_);
    }

    function setLimits(uint128 marketCap_, uint128 objectionDeposit_) external onlyOwner {
        marketCap = marketCap_;
        objectionDeposit = objectionDeposit_;
        emit LimitsSet(marketCap_, objectionDeposit_);
    }

    /// @notice Anyone may trigger it; the money only ever goes to the treasury.
    function sendFees() external nonReentrant {
        uint256 amount = feesReady;
        if (amount == 0) revert Nothing();
        feesReady = 0;
        usdc.safeTransfer(treasury, amount);
        emit FeesSent(treasury, amount);
    }

    /// @dev Questions would be left without anyone to run them.
    function renounceOwnership() public pure override {
        revert NotAllowed();
    }

    // ---------------------------------------------------------------- views

    function count() external view returns (uint256) {
        return _markets.length;
    }

    function getMarkets(uint256[] calldata ids) external view returns (Market[] memory list, uint8[] memory results) {
        list = new Market[](ids.length);
        results = new uint8[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            list[i] = _markets[ids[i]];
            results[i] = finalResult(ids[i]);
        }
    }

    function getApprovers() external view returns (address[] memory) {
        return _approvers;
    }

    function getShares(address user, uint256[] calldata ids) external view returns (uint256[2][] memory list) {
        list = new uint256[2][](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            Market storage m = _markets[ids[i]];
            list[i] = [vault.balanceOf(user, m.yesId), vault.balanceOf(user, m.noId)];
        }
    }

    function supportsInterface(bytes4 i) external pure returns (bool) {
        return i == 0x01ffc9a7 || i == 0x4e2312e0; // ERC-165 and the ERC-1155 receiver
    }

    // ---------------------------------------------------------------- inside

    function _both() private pure returns (uint256[] memory list) {
        list = new uint256[](2);
        (list[0], list[1]) = (1, 2);
    }

    function _open(uint256 id, uint256 deadline) private view returns (Market storage m) {
        if (block.timestamp > deadline) revert Expired();
        m = _markets[id];
        if (block.timestamp >= m.closeTime) revert Closed();
    }

    function _count(Market storage m, uint256 amount, uint256 fee) private {
        m.volume = _u128(m.volume + amount);
        m.fees = _u128(m.fees + fee);
        feesReady += fee;
    }

    function _sharesFor(uint256 mine, uint256 other, uint256 net) private pure returns (uint256) {
        return mine + net - Math.mulDiv(mine, other, other + net, Math.Rounding.Ceil);
    }

    /// @dev fee = shares x rate x price x (1 - price), with price = amount / shares.
    function _fee(uint256 rate, uint256 amount, uint256 shares) private pure returns (uint256) {
        return Math.mulDiv(amount * rate, shares - amount, shares * BPS, Math.Rounding.Ceil);
    }

    function _quoteBuy(Market storage m, bool yes, uint256 amount) private view returns (uint256 shares, uint256 fee) {
        if (amount == 0) return (0, 0);
        _u128(amount);
        (uint256 mine, uint256 other) = yes ? (uint256(m.yes), uint256(m.no)) : (uint256(m.no), uint256(m.yes));
        fee = _fee(m.feeRate, amount, _sharesFor(mine, other, amount));
        shares = _sharesFor(mine, other, amount - fee);
    }

    function _quoteSell(Market storage m, bool yes, uint256 shares) private view returns (uint256 amount, uint256 fee) {
        if (shares == 0) return (0, 0);
        _u128(shares);
        (uint256 mine, uint256 other) = yes ? (uint256(m.yes), uint256(m.no)) : (uint256(m.no), uint256(m.yes));
        // Largest g with (mine + shares - g) x (other - g) >= mine x other
        uint256 b = mine + shares + other;
        uint256 gross = (b - Math.sqrt(b * b - 4 * shares * other, Math.Rounding.Ceil)) / 2;
        fee = gross == 0 ? 0 : _fee(m.feeRate, gross, shares);
        amount = gross - fee;
    }

    function _u128(uint256 x) private pure returns (uint128) {
        if (x > type(uint128).max) revert BadInput();
        return uint128(x);
    }
}
