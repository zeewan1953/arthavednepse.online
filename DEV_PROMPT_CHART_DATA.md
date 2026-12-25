# डेभलपरका लागि प्रम्प्ट: ऐतिहासिक डाटा डाटाबेसमा, चार्ट डाटाबेसबाट, लाइभ छुट्टै

तलको पाठ जस्ताको तस्तै डेभलपरलाई दिनुहोस्।

---

## काम

NEPSE एपको `Action_Nepse_Combined` मा यी चार कुरा मिलाउनु:

1. सबै सिम्बोलको सबै ऐतिहासिक डाटा डाटाबेसमा सुरक्षित राख्नु।
2. डाटा ShareHub API बाट तानेर पूरा डाटाबेस बनाउनु।
3. चार्टमा सबै ऐतिहासिक डाटा डाटाबेसबाटै पठाउनु।
4. लाइभ बजारको डाटा मात्र रियल टाइममा छुट्टै जोड्नु।

साथै सर्च गर्दा सबै सिम्बोलको नाम आउनु र चार्टमा पूरा इतिहास लोड हुनु।

## 1. डाटाबेस

- चार्ट स्टोर: `src/lib/charting/store.ts`। यसले `CHART_DATABASE_URL` (Postgres), `CHART_TURSO_DATABASE_URL` + `CHART_TURSO_AUTH_TOKEN` (Turso), वा स्थानीय `data/chart.db` प्रयोग गर्छ। यो क्रम नबदल्नु।
- टेबल: `symbols` (symbol, name, sector, kind, listed), `ohlcv_daily`, `ohlcv_intraday`।
- भण्डारण नियम: 1m र 1D मात्र लेख्नु।
  - 1W र 1M दैनिक (1D) बाट पढ्दा बनाउनु।
  - 5m, 15m, 30m, 1h, 2h, 4h 1m बाट पढ्दा बनाउनु।
  - यसरी डाटा दोहोरो वा बनावटी हुँदैन।
- मूल्य: डाटाबेसमा raw (`isAdjust=false`) मूल्य मात्र लेख्नु। Adjusted मूल्य पढ्दा corporate action बाट बनाउनु।
- Sync फेरि चलाउँदा दोहोरो row नबनोस् (symbol + date/time मा unique)। पुरानै row भए update गर्नु।
- आफ्नै sync ले लेखेका row र पछिल्ला ५ दिनका final candle मात्र replace गर्नु। NEPSE official वा dual-source row कहिल्यै नढाक्नु।
- Sync रोकिएको ठाउँबाट फेरि चल्न सकोस् (resumable)। एक सिम्बोल फेल हुँदा अरू नरोकियोस्।

## 2. ShareHub बाट पूरा इतिहास तान्ने

- Script: `scripts/sync-chart-history.mjs` (npm `sync:chart-history`)।
- सबै सिम्बोलको सुरुदेखि आजसम्मको 1D डाटा तान्नु। `symbols` टेबलका सबै सिम्बोल समेट्नु (index, sector index, mutual fund, debenture सहित)।
- `countback` को सीमा (~6000) ध्यान दिनु; लामो इतिहास टुक्रा-टुक्रा माग्नु।
- 1m डाटा उपलब्ध भएको अवधिको मात्र तान्नु।
- Symbol नाम case-sensitive छ; map गर्नु: `NEPSE INDEX` → `NEPSE`, sector index नामहरू।
- Flags राख्नु: `--all`, `--symbols=`, `--dry-run`, `--refresh-tail=N`।
- चलाएपछि summary देखाउनु: कति bars, कति symbols, मिति दायरा, कति failed।

## 3. चार्ट डाटा

- ब्राउजरले कहिल्यै सिधै ShareHub लाई candle माग नगरोस्। सबै candle `/api/chart/udf/history` बाट आउनु।
- `src/lib/tradingview/datafeed.ts`: `getBars` र history seeding केवल UDF बाट। ShareHub direct fetch हटाउनु।
- `src/lib/charting/udf.ts`: intraday पनि पहिले डाटाबेस हेर्नु। स्रोत तब मात्र हेर्नु जब session खुला छ र डाटाबेस १५ मिनेटभन्दा पुरानो छ।
- सबै समर्थित timeframes (1m, 5m, 15m, 30m, 1h, 2h, 4h, 1D, 1W, 1M) काम गर्नु।
- पछाडि scroll गर्दा पुरानो डाटा डाटाबेसबाटै थपिँदै जाओस् (paging)। 1997 सम्म पुग्नु।
- डाटा नभएको सिम्बोलमा बनावटी candle नदेखाउनु; स्पष्ट "डाटा छैन" देखाउनु।
- OHLC असम्भव नहोस्: high ≥ open/close, low ≤ open/close, high ≥ low। `scripts/repair-chart-data.mjs` जस्तै जाँच राख्नु।

## 4. लाइभ डाटा (छुट्टै)

- लाइभ डाटा मात्र रियल टाइममा आउनु: WebSocket/SSE बाट अन्तिम (चलिरहेको) candle update।
- लाइभ tick ऐतिहासिक टेबलमा नलेख्नु। Candle बन्द भएपछि मात्र डाटाबेसमा final row लेख्नु।
- इन्टरनेट वा WS टुट्दा चार्ट नरोकियोस्; डाटाबेसको अन्तिम candle देखाइरहोस् र फेरि जोडियोस्।
- लाइभ र ऐतिहासिक डाटा मिसिएर दोहोरो candle नबनोस्।

## 5. सर्च

- सर्च स्रोत `symbols` टेबल हो, ShareHub होइन। `src/app/api/chart/udf/search/route.ts` र `src/components/level/chart/SymbolSearch.tsx` हेर्नु।
- खाली सर्चमा सबै सिम्बोल देखाउनु (सीमा 5000 भए पनि सबै चार्ट गर्न मिल्ने सिम्बोल)।
- नाम वा symbol को कुनै भाग टाइप गर्दा मिल्ने सबै आउनु (prefix मात्र होइन)। ठूलो/सानो अक्षर नभिन्नोस्।
- नतिजामा symbol, कम्पनीको नाम, sector, प्रकार (stock/index/mutual fund/debenture) देखाउनु।
- खाली डाटा भएको सिम्बोल पनि सूचीमा आउनु, तर चार्टमा "डाटा छैन" भन्नु।
- सर्च नतिजा 30 सेकेन्ड cache गर्नु; `getDataVersion()` बदलिएपछि cache फाल्नु।
- सिम्बोल छानेपछि पूरा इतिहास लोड होस् (माथिको paging)।

## 6. जाँच (acceptance)

- `npx tsc --noEmit` र `npm run build` पास।
- `node scripts/test-chart-data.mjs`: DB र endpoint जाँच। Fail 0।
- `node scripts/test-chart-browser.mjs NABIL`: चार्टमा candle + volume देखिनु, 2015 सम्म scroll गर्दा 2000+ bars आउनु।
- कम्तीमा ५ सिम्बोल (stock, index, mutual fund, debenture) मा डाटाबेस र स्रोतको मूल्य मिल्नु।
- सर्चमा ३ अक्षर टाइप गर्दा सबै मिल्ने सिम्बोल आउनु; खाली सर्चमा पूरा सूची आउनु।
- लाइभ टेस्ट: बजार खुला हुँदा अन्तिम candle अपडेट हुनु, तर ऐतिहासिक row दोहोरो नबन्नु।

## 7. नियम

- वास्तविक डाटा मात्र। Placeholder, dummy वा अनुमानित candle कहिल्यै नराख्नु।
- Login, cookie र session नबिगार्नु।
- Deploy नगर्नु। परिवर्तन local मा मात्र।
- अन्त्यमा छोटो रिपोर्ट दिनु: के बदलियो, कति bars/सिम्बोल, कुन जाँच पास भयो, के बाँकी छ।
