import chess
from exchange_evaluator import ExchangeEvaluator

class TacticalFilter:
    @staticmethod
    def get_actual_hanging_pieces(board: chess.Board, color: chess.Color, min_loss: int = 2) -> list:
        """
        LỌC CHIẾU ÁO (CHECK FILTER):
        Kiểm tra xem đối phương có thực sự ăn được quân bị treo hay không, 
        đặc biệt trong trường hợp họ đang bị chiếu và bắt buộc phải thoát chiếu.
        """
        actual_hanging = []
        
        if board.is_check():
            for move in board.legal_moves:
                if board.is_capture(move):
                    sq = move.to_square
                    piece = board.piece_at(sq)
                    if piece and piece.color == color:
                        loss = ExchangeEvaluator.evaluate_exchange(board, sq)
                        if loss >= min_loss and (sq, loss) not in actual_hanging:
                            actual_hanging.append((sq, loss))
            return actual_hanging
        else:
            return ExchangeEvaluator.get_hanging_pieces(board, color, min_loss)

    @staticmethod
    def is_normal_trade(val_pre: int, val_post: int, is_capture: bool) -> bool:
        """
        LỌC ĐỔI QUÂN (TRADE FILTER):
        Phân biệt giữa "Thí quân" (Sacrifice) và "Đổi quân ngang" (Trade).
        """
        delta = val_post - val_pre
        if is_capture and abs(delta) < 30:
            return True
        return False
