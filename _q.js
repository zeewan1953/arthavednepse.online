const Database = require("better-sqlite3");
const db = new Database("data/chart.db");
console.log("MF sample:", db.prepare("SELECT symbol, name FROM symbols WHERE kind = 'mutual_fund' LIMIT 3").all());
console.log("DB sample:", db.prepare("SELECT symbol, name FROM symbols WHERE kind = 'debenture' LIMIT 3").all());
EOF