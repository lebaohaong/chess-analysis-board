import chess

PIECE_VALUES = {
    chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3,
    chess.ROOK: 5, chess.QUEEN: 9, chess.KING: float('inf')
}

class ExchangeEvaluator:
    @staticmethod
    def get_piece_value(piece: chess.Piece) -> int:
        if not piece: return 0
        return PIECE_VALUES.get(piece.piece_type, 0)

    @classmethod
    def evaluate_exchange(cls, board: chess.Board, square: chess.Square, depth: int = 0) -> int:
        victim = board.piece_at(square)
        if not victim: return 0

        attackers = board.attackers(not victim.color, square)
        if not attackers: return 0

        # Xác định LVA (Least Valuable Attacker)
        lva_square = min(attackers, key=lambda sq: cls.get_piece_value(board.piece_at(sq)))
        
        sim_board = board.copy()
        sim_board.push(chess.Move(lva_square, square))

        value = cls.get_piece_value(victim) - cls.evaluate_exchange(sim_board, square, depth + 1)
        return value if depth == 0 else max(0, value)

    @classmethod
    def get_hanging_pieces(cls, board: chess.Board, color: chess.Color, min_loss: int = 2) -> list:
        hanging = []
        for sq in chess.SQUARES:
            piece = board.piece_at(sq)
            if piece and piece.color == color:
                loss = cls.evaluate_exchange(board, sq)
                if loss >= min_loss:
                    hanging.append((sq, loss))
        return hanging

    @classmethod
    def is_piece_trapped(cls, board: chess.Board, square: chess.Square) -> bool:
        piece = board.piece_at(square)
        if not piece: return False
        
        if cls.evaluate_exchange(board, square) < 2: return False

        for move in board.legal_moves:
            if move.from_square == square:
                sim_board = board.copy()
                sim_board.push(move)
                if cls.evaluate_exchange(sim_board, move.to_square) < 2:
                    return False
        return True
