import chess
from exchange_evaluator import ExchangeEvaluator
from wpl_evaluator import WPLEvaluator
from tactical_filter import TacticalFilter


def score_to_cp(score: dict, mate_score: int = 10000) -> int:
    """Tương đương score.score(mate_score=...) của chess.engine.PovScore"""
    if not score:
        return 0
    if score["type"] == "mate":
        return mate_score if score["value"] > 0 else -mate_score
    return score["value"]


def pov_score(score: dict, white_to_move_when_analysed: bool, want_color_white: bool) -> dict:
    """
    Stockfish.js luôn trả cp/mate từ góc nhìn của bên ĐANG ĐI (side to move)
    tại thời điểm phân tích. Hàm này chuyển nó về góc nhìn want_color_white.

    Tương đương PovScore.pov(color) trong python-chess.
    """
    if not score:
        return None
    # Nếu bên đang đi (lúc phân tích) khác với màu ta muốn xem -> đảo dấu
    if white_to_move_when_analysed == want_color_white:
        return score
    return {"type": score["type"], "value": -score["value"]}


class BrilliantClassifier:

    @classmethod
    def get_win_percent(cls, score: dict) -> float:
        return WPLEvaluator.get_win_percent(score)

    @classmethod
    def is_brilliant(cls, board_before: chess.Board, move: chess.Move,
                      eval_pre: dict, eval_post: dict) -> bool:
        """
        GIỮ NGUYÊN VẸN LOGIC GỐC: Bộ lọc nhận diện Thiên tài nghiêm ngặt.

        eval_pre / eval_post: dict được gửi từ JS, dạng:
          {
            "score": {"type": "cp"|"mate", "value": int},  # từ góc nhìn side-to-move
            "white_to_move": bool  # True nếu lúc phân tích là lượt Trắng đi
          }
        """
        turn = board_before.turn  # True = White

        # info_pre["score"].pov(turn)  ->  quy đổi eval_pre về góc nhìn turn
        wr_pre_score = pov_score(eval_pre["score"], eval_pre["white_to_move"], turn)
        wr_pre = cls.get_win_percent(wr_pre_score)

        hanging_before = sum(loss for _, loss in ExchangeEvaluator.get_hanging_pieces(board_before, turn, 2))
        is_trapped = ExchangeEvaluator.is_piece_trapped(board_before, move.from_square)

        sim_board = board_before.copy()
        sim_board.push(move)

        eval_post_score = pov_score(eval_post["score"], eval_post["white_to_move"], turn)
        wr_post = cls.get_win_percent(eval_post_score)

        if wr_pre - wr_post > 0.02:
            return False

        if eval_post_score:
            if (eval_post_score["type"] == "mate" and eval_post_score["value"] < 0) or \
               (eval_post_score["type"] == "cp" and eval_post_score["value"] < 0):
                return False

        raw_hanging_after = ExchangeEvaluator.get_hanging_pieces(sim_board, turn, 2)
        valid_hanging_after = [(sq, loss) for sq, loss in raw_hanging_after
                                if any(m.to_square == sq for m in sim_board.legal_moves)]

        hanging_after = sum(loss for _, loss in valid_hanging_after)
        if hanging_after == 0 or hanging_after < hanging_before:
            return False
        if is_trapped:
            return False

        for sq, _ in valid_hanging_after:
            valid_enemy_moves = [m for m in sim_board.legal_moves if m.to_square == sq]
            if valid_enemy_moves:
                trap_board = sim_board.copy()
                trap_board.push(valid_enemy_moves[0])
                if any(trap_board.is_checkmate() for m in trap_board.legal_moves):
                    return False

        if board_before.is_capture(move):
            captured_piece = board_before.piece_at(move.to_square)
            captured_value = 1 if (not captured_piece and board_before.is_en_passant(move)) \
                else ExchangeEvaluator.get_piece_value(captured_piece)
            attacker_piece = board_before.piece_at(move.from_square)
            attacker_value = ExchangeEvaluator.get_piece_value(attacker_piece)

            is_attacker_hanging = any(sq == move.to_square for sq, _ in valid_hanging_after)
            if is_attacker_hanging:
                net_profit = captured_value - attacker_value
                if net_profit >= -1:
                    return False

        return True

    @classmethod
    def classify(cls, board_before: chess.Board, move: chess.Move,
                 eval_pre_multipv: list, eval_post: dict, prev_wp_loss: float = 0.0) -> dict:
        """
        Định tuyến và trả về khối dữ liệu (Dict) chứa Label, WPL, và CP Loss.

        eval_pre_multipv: list các dict eval (multipv=2 từ JS), mỗi phần tử:
          {
            "score": {"type":"cp"|"mate","value":int},
            "best_move": "e2e4" (uci, chỉ cần ở phần tử đầu),
            "white_to_move": bool
          }
        eval_post: dict eval của vị trí SAU khi đi (1 dòng đủ, multipv=1)
        """
        turn = board_before.turn

        top_line = eval_pre_multipv[0]
        top_move_uci = top_line.get("best_move")

        score_pre = pov_score(top_line["score"], top_line["white_to_move"], turn)
        val_pre = score_to_cp(score_pre, mate_score=10000)
        wr_pre = cls.get_win_percent(score_pre)

        sim_board = board_before.copy()
        sim_board.push(move)

        score_post = pov_score(eval_post["score"], eval_post["white_to_move"], turn)
        val_post = score_to_cp(score_post, mate_score=10000)
        wr_post = cls.get_win_percent(score_post)

        wp_loss = max(0.0, wr_pre - wr_post)
        cp_loss = max(0, val_pre - val_post)
        is_top_move = (top_move_uci == move.uci())
        is_capture = board_before.is_capture(move)

        classification = None

        # 1. BỘ LỌC BỎ LỠ (MISS)
        if prev_wp_loss >= WPLEvaluator.THRESHOLDS["inaccuracy"]:
            if (prev_wp_loss * 0.7) <= wp_loss <= (prev_wp_loss * 1.4):
                classification = "miss"

        # 2. BỘ LỌC BẮT BUỘC (FORCED)
        if not classification and board_before.legal_moves.count() == 1:
            classification = "forced"

        # 3. BỘ LỌC THIÊN TÀI (BRILLIANT)
        if not classification and cls.is_brilliant(board_before, move, top_line, eval_post):
            classification = "brilliant"

        # 4. BỘ LỌC TUYỆT VỜI (GREAT)
        if not classification and is_top_move and len(eval_pre_multipv) > 1:
            second_line = eval_pre_multipv[1]
            score_pre_second = pov_score(second_line["score"], second_line["white_to_move"], turn)
            wr_pre_second = cls.get_win_percent(score_pre_second)
            if (wr_pre - wr_pre_second) >= 0.085:
                if not TacticalFilter.is_normal_trade(val_pre, val_post, is_capture):
                    classification = "great"

        # 5. TIÊU CHUẨN (WPL HIERARCHY)
        if not classification:
            classification = WPLEvaluator.get_base_label(wp_loss, is_top_move)

        return {
            "label": classification,
            "wp_loss": wp_loss,
            "cp_loss": min(cp_loss, 1000),
            "accuracy": WPLEvaluator.calculate_accuracy(wp_loss)
        }
