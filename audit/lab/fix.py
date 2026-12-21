bt = chr(96)
p = "tests/backtest/mtf_daily_diag.run.test.ts"
s = open(p).read()
s = s.replace('md.push("| Cap% | N | WR% | PF | maxDD% |' + bt + ');', 'md.push("| Cap% | N | WR% | PF | maxDD% |");')
s = s.replace('md.push("|---|---|---|---|---|' + bt + ');', 'md.push("|---|---|---|---|---|");')
s = s.replace("unit tests pass)." + bt + ");", "unit tests pass).);")
open(p, "w").write(s)
print("done")
