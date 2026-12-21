"use client";
import { useState, useEffect } from "react";

interface BrokerStock {
  symbol: string;
  buyAmt: number;
  sellAmt: number;
  buyQty: number;
  sellQty: number;
  netAmt: number;
}

interface BrokerStocksGridProps {
  brokerCode: string;
  brokerName: string;
  maxDisplay?: number;
}

export function BrokerStocksGrid({ brokerCode, brokerName, maxDisplay = 25 }: BrokerStocksGridProps) {
  const [stocks, setStocks] = useState<BrokerStock[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    fetchBrokerStocks();
  }, [brokerCode]);

  const fetchBrokerStocks = async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/broker/${brokerCode}`);

      if (!response.ok) {
        console.error(`API error: ${response.status} ${response.statusText}`);
        setStocks([]);
        setLoading(false);
        return;
      }

      const data = await response.json();

      if (!data.stocks || !Array.isArray(data.stocks)) {
        console.warn(`No stocks data in response for broker ${brokerCode}`, data);
        setStocks([]);
        setLoading(false);
        return;
      }

      // Map the response format to our interface
      const mappedStocks = data.stocks.map((stock: any) => ({
        symbol: stock.symbol || stock.name || 'UNKNOWN',
        buyAmt: Number(stock.buyAmt) || 0,
        sellAmt: Number(stock.sellAmt) || 0,
        buyQty: Number(stock.buyQty) || 0,
        sellQty: Number(stock.sellQty) || 0,
        netAmt: (Number(stock.netAmt) || Number(stock.buyAmt || 0) - Number(stock.sellAmt || 0)) || 0,
      }));

      setStocks(mappedStocks);
    } catch (error) {
      console.error(`Failed to fetch stocks for broker ${brokerCode}:`, error);
      setStocks([]);
    } finally {
      setLoading(false);
    }
  };

  const displayStocks = expanded ? stocks : stocks.slice(0, maxDisplay);
  const hasMore = stocks.length > maxDisplay;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-4">
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-border border-t-primary" />
        <span className="ml-2 text-xs text-muted">Loading stocks...</span>
      </div>
    );
  }

  if (!stocks.length) {
    return (
      <div className="py-4 text-center">
        <p className="text-xs text-muted">No stock data available for this broker</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Grid Display (5 columns) */}
      <div className="grid grid-cols-5 gap-2">
        {displayStocks.map((stock) => (
          <div
            key={stock.symbol}
            className="rounded border border-border bg-surface-2 p-2 hover:bg-primary/5 transition"
          >
            {/* Symbol */}
            <div className="text-xs font-bold text-foreground mb-1 truncate">
              {stock.symbol}
            </div>

            {/* Buy/Sell Amounts */}
            <div className="space-y-1 text-xs">
              {/* Buy */}
              {stock.buyAmt > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted">Buy:</span>
                  <span className="font-semibold text-profit">
                    {formatCompactAmount(stock.buyAmt)}
                  </span>
                </div>
              )}

              {/* Sell */}
              {stock.sellAmt > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted">Sell:</span>
                  <span className="font-semibold text-loss">
                    {formatCompactAmount(stock.sellAmt)}
                  </span>
                </div>
              )}

              {/* Net */}
              {stock.netAmt !== 0 && (
                <div className="flex items-center justify-between pt-1 border-t border-border/50">
                  <span className="text-muted">Net:</span>
                  <span className={`font-semibold text-xs ${stock.netAmt > 0 ? 'text-profit' : 'text-loss'}`}>
                    {stock.netAmt > 0 ? '+' : ''}{formatCompactAmount(stock.netAmt)}
                  </span>
                </div>
              )}
            </div>

            {/* Quantities (if available) */}
            {(stock.buyQty > 0 || stock.sellQty > 0) && (
              <div className="text-xs text-muted mt-2 pt-2 border-t border-border/50">
                {stock.buyQty > 0 && <div>B: {formatCompactVolume(stock.buyQty)}</div>}
                {stock.sellQty > 0 && <div>S: {formatCompactVolume(stock.sellQty)}</div>}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Expand/Collapse Button */}
      {hasMore && (
        <div className="flex justify-center pt-2">
          <button
            onClick={() => setExpanded(!expanded)}
            className="px-3 py-1 text-xs font-semibold text-primary hover:text-primary/80 border border-primary rounded transition"
          >
            {expanded ? `Show Less (${maxDisplay} of ${stocks.length})` : `Show All (${stocks.length} stocks)`}
          </button>
        </div>
      )}

      {/* Summary Stats */}
      <div className="pt-2 border-t border-border text-xs text-muted">
        <div className="flex justify-between">
          <span>Total Stocks: {stocks.length}</span>
          <span>
            Buy Stocks: {stocks.filter((s) => s.buyAmt > 0).length} | Sell Stocks: {stocks.filter((s) => s.sellAmt > 0).length}
          </span>
        </div>
      </div>
    </div>
  );
}

function formatCompactAmount(amount: number): string {
  if (amount === 0) return "0";
  const abs = Math.abs(amount);
  if (abs >= 1e7) {
    return `${(amount / 1e7).toFixed(2)}Cr`;
  }
  if (abs >= 1e5) {
    return `${(amount / 1e5).toFixed(2)}L`;
  }
  if (abs >= 1e3) {
    return `${(amount / 1e3).toFixed(1)}K`;
  }
  return amount.toString();
}

function formatCompactVolume(volume: number): string {
  if (volume === 0) return "0";
  if (volume >= 1e6) {
    return `${(volume / 1e6).toFixed(1)}M`;
  }
  if (volume >= 1e3) {
    return `${(volume / 1e3).toFixed(0)}K`;
  }
  return volume.toString();
}
