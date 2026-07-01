from flask import Flask, request, jsonify, send_from_directory
import os
import chess
from classifier import BrilliantClassifier
from wpl_evaluator import WPLEvaluator

app = Flask(__name__)

LABEL_DISPLAY = {
    "book": "📖 Giáo khoa",
    "forced": "🔒 Bắt buộc",
    "brilliant": "!! Thiên tài",
    "great": "! Tuyệt vời",
    "best": "★ Tốt nhất",
    "excellent": "Xuất sắc",
    "good": "Tốt",
    "inaccuracy": "?! Không chính xác",
    "mistake": "? Sai lầm",
    "blunder": "?? Sai lầm nghiêm trọng",
    "miss": "✖ Bỏ lỡ",
}


@app.route('/<path:filename>')
def serve_files(filename):
    return send_from_directory(os.path.dirname(os.path.abspath(__file__)), filename)


@app.route('/')
def index():
    return send_from_directory(os.path.dirname(os.path.abspath(__file__)), 'index.html')


@app.route('/api/analyze', methods=['POST'])
def analyze():
    """
    Nhận JSON từ JS:
    {
      "fens": ["<fen_before_move_1>", "<fen_before_move_2>", ...],  # độ dài = số nước đi
      "moves_uci": ["e2e4", "g8f6", ...],
      "evals_pre": [ [line1, line2], [line1, line2], ... ],  # multipv=2 mỗi nước, trước khi đi
      "evals_post": [ line, line, ... ],                      # multipv=1 mỗi nước, sau khi đi
      "white_player": "...", "black_player": "...",
      "white_elo": 0, "black_elo": 0
    }

    Mỗi "line" có dạng:
      { "score": {"type": "cp"|"mate", "value": int}, "best_move": "e2e4", "white_to_move": bool }
    """
    data = request.get_json(force=True)

    fens         = data.get("fens", [])
    moves_uci    = data.get("moves_uci", [])
    evals_pre    = data.get("evals_pre", [])
    evals_post   = data.get("evals_post", [])
    white_player = data.get("white_player", "Unknown")
    black_player = data.get("black_player", "Unknown")
    white_elo    = int(data.get("white_elo") or 0)
    black_elo    = int(data.get("black_elo") or 0)

    if not (len(fens) == len(moves_uci) == len(evals_pre) == len(evals_post)):
        return jsonify({"error": "Dữ liệu đầu vào không khớp độ dài (fens/moves/evals)."}), 400

    results = []
    prev_wp_loss = 0.0

    for i in range(len(fens)):
        board = chess.Board(fens[i])
        move = chess.Move.from_uci(moves_uci[i])
        san_move = board.san(move)
        turn = "White" if board.turn == chess.WHITE else "Black"

        eval_pre_multipv = evals_pre[i]   # list 1-2 dict
        eval_post = evals_post[i]         # 1 dict

        clf_data = BrilliantClassifier.classify(
            board, move, eval_pre_multipv, eval_post, prev_wp_loss=prev_wp_loss
        )

        prev_wp_loss = clf_data["wp_loss"]

        # Điểm số hiển thị sau nước đi (vd: +1.15 / -2.35), luôn quy về góc nhìn TRẮNG
        post_score = eval_post.get("score")
        post_white_to_move = eval_post.get("white_to_move")
        score_display = None
        if post_score:
            if post_score["type"] == "mate":
                m = post_score["value"]
                white_winning = m > 0 if post_white_to_move else m < 0
                score_display = f"#{'+' if white_winning else '-'}{abs(m)}"
            else:
                cp_white = post_score["value"] if post_white_to_move else -post_score["value"]
                score_display = f"{cp_white / 100:+.2f}"

        results.append({
            "ply": i + 1,
            "turn": turn,
            "move_san": san_move,
            "move_uci": move.uci(),
            "classification": clf_data["label"],
            "label_display": LABEL_DISPLAY.get(clf_data["label"], clf_data["label"]),
            "wp_loss": clf_data["wp_loss"],
            "cp_loss": clf_data["cp_loss"],
            "accuracy": clf_data["accuracy"],
            "score_display": score_display,
        })

    # ── THỐNG KÊ TỪNG BÊN ──
    both_have_elo = white_elo > 0 and black_elo > 0
    stats = {}
    for side, player_name, player_elo in [
        ("White", white_player, white_elo),
        ("Black", black_player, black_elo),
    ]:
        side_moves = [m for m in results if m["turn"] == side]
        if not side_moves:
            stats[side] = None
            continue

        avg_cp_loss = sum(m["cp_loss"] for m in side_moves) / len(side_moves)
        avg_accuracy = sum(m["accuracy"] for m in side_moves) / len(side_moves)

        label_counts = {}
        for m in side_moves:
            lbl = m["classification"]
            label_counts[lbl] = label_counts.get(lbl, 0) + 1

        performance = None
        if both_have_elo:
            performance = WPLEvaluator.calculate_performance(avg_accuracy, player_elo)

        notable = {}
        for target_label in ["brilliant", "great", "miss"]:
            count = label_counts.get(target_label, 0)
            if count > 0:
                notable[target_label] = {
                    "count": count,
                    "moves": [m["move_san"] for m in side_moves if m["classification"] == target_label]
                }

        stats[side] = {
            "player_name": player_name,
            "player_elo": player_elo,
            "avg_accuracy": avg_accuracy,
            "avg_cp_loss": avg_cp_loss,
            "performance": performance,
            "label_counts": label_counts,
            "notable": notable,
        }

    return jsonify({
        "results": results,
        "stats": stats,
        "both_have_elo": both_have_elo,
    })


if __name__ == '__main__':
    print("Truy cập: http://127.0.0.1:5000")
    app.run(port=5000, debug=True)