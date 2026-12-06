# 2027 data audit and conflicts

Audit snapshot: **2026-12-06**. The checked source snapshots are the official IPL
auction-list PDF dated **2026-12-03** and the official retention announcement
dated **2026-11-18**.

## Conflicts

No conflicts were found in the summary fields compared for this audit. Counts,
franchise retained totals, remaining purses, available slots, overseas totals,
and the auction-list serial range agree with the published sources listed below.
This is a summary and structural comparison, not a ball-by-ball revalidation of
every player biography.

## Checks

| Field | Repository | Published source | Result |
|---|---:|---:|---|
| Auction pool | 282 | 282; auction-list serials 1–282 | Match |
| Retained pool | 184 | 184, including 55 overseas | Match |
| Combined pool | 466 | 282 auction-listed + 184 retained | Match |
| Franchises | 10 | 10 | Match |
| Open slots | 66 | 66, including 25 overseas | Match |
| Team purse / retained / overseas totals | All ten rows match | Official franchise table | Match |
| Auction categories | 12 capped Indian, 64 capped overseas, 196 uncapped Indian, 10 uncapped overseas | Official announcement | Match |

## Sources

- Board of Control for Cricket in India / IPL, “TATA IPL 2027 Player Auction
  List Announced,” published **2026-12-03**:
  https://www.iplt20.com/news/article/tata-ipl-2027-player-auction-list-announced
- Official IPL, “TATA IPL 2027 - Auction List - 3.12.26,” snapshot
  **2026-12-03**:
  https://www.iplt20.com/cms/files/jot2qw8s50z1/1C2rzkzPKzoAooxX6DUxJ2/98f575a1549feb25c4834476e1cfd4cb/TATA_IPL_2027_Auction_List_3rd_December.pdf
- Board of Control for Cricket in India / IPL, “TATA IPL 2027 Player Retentions
  announced,” published **2026-11-18**:
  https://www.iplt20.com/news/article/tata-ipl-2027-player-retentions-announced
- Official IPL, auction overview and purse table, checked **2026-12-06**:
  https://www.iplt20.com/auction/2027/to-be-auctioned

The repository snapshot date in `src/data/ipl2027.json` is **2026-12-04**. The
auction-list identity, set, category, cap-count, and reserve-price fields are
transcribed from the official PDF. Retention salary and franchise fields are
transcribed from the official retention PDF/list. This audit did not add or
infer player performance statistics.
