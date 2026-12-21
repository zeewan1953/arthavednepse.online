export const runtime = "nodejs";

/** GET /api/chart/udf/config — UDF capabilities for the chart. */
export function GET() {
  return Response.json({
    supported_resolutions: ["1", "2", "3", "5", "10", "15", "30", "45", "60", "1D", "1W", "1M"],
    supports_search: true,
    supports_group_request: false,
    supports_marks: false,
    supports_time: true,
    exchanges: [{ value: "NEPSE", name: "NEPSE", desc: "Nepal Stock Exchange" }],
    symbols_types: [
      { name: "Stock", value: "stock" },
      { name: "Index", value: "index" },
      { name: "Mutual Fund", value: "mutual_fund" },
      { name: "Debenture", value: "debenture" },
    ],
  });
}
