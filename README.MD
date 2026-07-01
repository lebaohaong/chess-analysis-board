# Hoàng Chess Analysis Engine (v3.0)

A hybrid client-server chess analysis and move classification system. The application leverages the deep computational capabilities of Stockfish (Web Worker) on the client side, combined with a Flask-based backend server that accurately classifies move quality based on Win Percent Loss (WPL) and structural static filters.

## 🪐 Architecture Overview

The project is built on a **Client-Server Hybrid** model:
1. **Frontend (Client-side Execution):** Renders the chess interface, handles user inputs (PGN paste / Chess.com API fetching), and runs `stockfish.js` inside a dedicated Web Worker to maintain UI responsiveness and avoid blocking the main rendering thread.
2. **Backend (Server-side Classification):** A Python Flask API endpoint接收 incoming raw engine evaluations (`evals_pre`, `evals_post`), normalizes them into White's Point-of-View (`pov_score`), and routes them through rigorous static filters to execute real-time classification.

---

## 🛠 Source Code Layout & Core Modules

### 1. Client-side Layer
* `index.html`: Grid-based layout separating the PGN/API input control panel (Left Panel) and the advanced analytics / move ledger container (Right Panel).
* `style.css`: Modern Dark Theme (`#0a0a0f`) design system optimizing the real-time Evaluation Bar and classification badge animations.
* `script.js`: Core frontend controller. Manages Web Worker orchestration for Stockfish and executes sequential PGN move analysis.
    * *Optimization:* For each unique FEN, the engine invokes `MultiPV=2` exactly once. The evaluation AFTER the current move (`evals_post`) is recycled as the evaluation BEFORE the next move (`evals_pre`), completely eliminating baseline discrepancies caused by low-depth analysis (`Depth=14`).

### 2. Server-side Layer
* `server.py` (Flask App): Hosts the `/api/analyze` REST endpoint. Translates evaluation metrics into normalized scores and computes final post-game performance metrics for both players.
* `wpl_evaluator.py`: Converts centipawn values (`cp`) into winning probabilities using a standardized Sigmoid activation function:
    WP = 1 / (1 + e^(-0.00368208 * cp))
    Calculates overall move accuracy based on Win Percent Loss (WPL = WP_pre - WP_post):
    Accuracy = 100 * e^(-WPL * 3.5)
* `classifier.py` (`BrilliantClassifier`): Evaluates and labels moves through 5 sequential logical gates:
    1.  **Miss:** Triggers if the opponent previously made an inaccuracy/mistake, but the player failed to capitalize on it (evaluated via a delta step against `prev_wp_loss`).
    2.  **Forced:** Triggers when the position contains only a single valid continuation (`legal_moves.count() == 1`).
    3.  **Brilliant:** Detects piece sacrifices that are structurally sound and maintain or increase the winning margin (WPL <= 0.02). Verifies piece hanging states before and after the move execution.
    4.  **Great:** Assigned to the single optimal line that vastly outperforms the second-best engine option (MultiPV line 2) by a margin of WPL >= 0.085, provided it is not a routine trade sequence.
    5.  **Standard WPL Hierarchy:** Assigns default labels based on strict WPL intervals: `best` (<0.02), `excellent` (<0.05), `good` (<0.10), `inaccuracy` (<0.20), `mistake` (<0.30), and `blunder`.
* `exchange_evaluator.py`: Simulates captures and tactical exchanges on a target square utilizing the **LVA (Least Valuable Attacker)** heuristic to measure net material loss.
* `tactical_filter.py`: Filters out ghost hanging statuses under king checks (`is_check`) and differentiates genuine tactical sacrifices from equal-value trades.

---

## 🚀 Installation & Local Deployment

### System Requirements
* Python 3.10+
* A modern web browser supporting Web Workers (Chrome, Edge, Firefox, Safari)
* The `stockfish.js` engine files placed directly in the project root directory.

### Execution Steps

1. Install required Python dependencies:
```bash
pip install flask python-chess
Start the backend Flask web server:

Bash
python server.py
Open your browser and navigate to the default local address:

[http://127.0.0.1:5000](http://127.0.0.1:5000)
🔄 Data Flow Model
[User PGN / Chess.com API] 
       │
       ▼
[script.js] ──(Web Worker)──► [stockfish.js (Depth 14, MultiPV 2)]
       │                                   │
       ▼                                   ▼
[Raw FENs & Move UCIs] ◄───────────────────┘
       │
       ▼ (POST /api/analyze)
   [server.py] ──► [BrilliantClassifier] ──► [Exchange/WPL Evaluator]
       │                                             │
       ▼ (JSON Response)                             ▼
[Render Board UI & Sparkline] ◄──────────────────────┘