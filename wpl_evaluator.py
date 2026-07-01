import math

class WPLEvaluator:
    MULTIPLIER = -0.00368208

    THRESHOLDS = {
        "best": 0.02,
        "excellent": 0.05,
        "good": 0.10,
        "inaccuracy": 0.20,
        "mistake": 0.30,
        "blunder": float('inf')
    }

    @classmethod
    def get_win_percent_from_cp(cls, cp: int) -> float:
        """Nhận cp thô (đã ở góc nhìn side-to-move), trả về win percent."""
        clipped_cp = max(-1000, min(1000, cp))
        return 1 / (1 + math.exp(cls.MULTIPLIER * clipped_cp))

    @classmethod
    def get_win_percent(cls, score: dict) -> float:
        """
        score: {"type": "cp"|"mate", "value": int}
        Giữ tương đương get_win_percent(eval_score: PovScore) gốc.
        """
        if not score:
            return 0.5
        if score["type"] == "mate":
            return 1.0 if score["value"] > 0 else 0.0
        return cls.get_win_percent_from_cp(score["value"])

    @classmethod
    def get_base_label(cls, wp_loss: float, is_top_move: bool) -> str:
        classification = "blunder"
        for label, threshold in cls.THRESHOLDS.items():
            if wp_loss < threshold:
                classification = label
                break
        
        if classification == "best" and not is_top_move:
            classification = "excellent"
            
        return classification

    @staticmethod
    def calculate_accuracy(wp_loss: float) -> float:
        """Chuyển đổi Win Percent Loss thành Độ chính xác (%)"""
        accuracy = 100 * math.exp(-wp_loss * 3.5)
        return max(0.0, min(100.0, accuracy))

    @staticmethod
    def calculate_performance(accuracy: float, player_elo: int = 0) -> int:
        """
        Ước tính Hiệu suất (Elo) dựa trên độ chính xác trung bình.
        Nếu có Elo thực (player_elo > 0), neo kết quả xung quanh Elo đó.
        Giới hạn ±250 Elo so với rating thực để tránh kết quả ảo.
        """
        if accuracy < 10:
            base_delta = -500
        else:
            base_delta = int((accuracy - 85.0) * 15)

        if player_elo > 0:
            delta = max(-250, min(250, base_delta))
            return player_elo + delta
        else:
            return max(400, 1500 + base_delta)
