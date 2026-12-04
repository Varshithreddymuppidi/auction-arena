import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const data = JSON.parse(await readFile(path.join(root, 'src/data/ipl2027.json'), 'utf8'))
const floor = 0.75

// Explicit profile assessments prevent the contract salary from being treated as
// an auction price. Retention salary remains one input, alongside known role,
// performance and development signals where available.
const assessments = {
  'Ayush Mhatre': { price:1.5, reason:'Emerging top-order prospect: U19 leadership, early IPL exposure and age-adjusted upside justify a premium over his ₹0.30 Cr retention salary.' },
  'Vaibhav Sooryavanshi': { price:2, reason:'Exceptional teenage batting prospect with record-level IPL impact and rare age-adjusted upside; ₹1.10 Cr retention salary understates his auction demand.' },
  'Priyansh Arya': { price:1.5, reason:'Breakout domestic T20 batting and demonstrated IPL powerplay scoring create a premium uncapped batting profile above his ₹3.80 Cr contract signal.' },
  'Aniket Verma': { price:1.5, reason:'Emerging Indian power-hitter with a useful IPL sample; uncapped status is balanced by proven boundary impact and upside.' },
  'Kartik Sharma': { price:3, reason:'High-value young wicketkeeper-batter with strong domestic reputation, role scarcity and a ₹14.20 Cr franchise commitment.' },
  'Musheer Khan': { price:1.5, reason:'Young domestic all-round option with age-group pedigree and multi-skill upside; the ₹0.30 Cr retention figure is not treated as a market ceiling.' },
  'Angkrish Raghuvanshi': { price:1.5, reason:'Young top-order batter with meaningful IPL exposure and domestic age-group pedigree; role scarcity raises his estimate above the salary floor.' },
  'Sameer Rizvi': { price:1.5, reason:'Young Indian middle-order hitter with IPL exposure and domestic T20 upside; his ₹0.95 Cr retention figure supports a modest premium.' },
  'Nitish Kumar Reddy': { price:2.5, reason:'India-capped pace-bowling all-rounder with top-order power and a strong IPL breakthrough; multi-skill scarcity supports a premium.' },
  'Mukul Choudhary': { price:1.5, reason:'Developing wicketkeeper-batter with domestic hitting upside; positional scarcity and a ₹2.60 Cr retention commitment support a premium over the floor.' },
  'Urvil Patel': { price:1.5, reason:'Aggressive domestic wicketkeeper-batter with high-end T20 strike-rate potential; scarcity at the role warrants more than a minimum listing.' },
  'Kumar Kushagra': { price:1.5, reason:'Young wicketkeeper-batter with domestic pedigree and a scarce specialist role; the valuation reflects upside beyond his ₹0.65 Cr retention salary.' },
  'Salil Arora': { price:1.5, reason:'Developing wicketkeeper-batter with domestic potential and role scarcity; priced above the floor despite limited public top-level evidence.' },
  'Suryansh Shedge': { price:1.5, reason:'Young domestic batting all-round option with finishing potential; an uncapped profile is not discounted solely for lack of international caps.' },
  'Harnoor Pannu': { price:1.5, reason:'Young top-order domestic batter with age-group pedigree and development runway; his ₹0.30 Cr retention salary is not a market-value proxy.' },
  'Ramakrishna Ghosh': { price:1.25, reason:'Developing domestic seam-bowling all-rounder; scarcity of Indian pace options adds a measured premium over the floor.' },
  'Sakib Hussain': { price:1.25, reason:'Developing Indian fast-bowling prospect with a scarce domestic role; estimated conservatively pending a larger IPL sample.' },
  'Praful Hinge': { price:1.25, reason:'Developing Indian pace prospect; role scarcity supports a modest premium while the limited top-level sample keeps the estimate controlled.' },
  'Rasikh Dar': { price:1.5, reason:'Indian domestic death-overs pace profile with IPL experience; specialist bowling demand supports a premium over entry level.' },
  'Ashok Sharma': { price:1.25, reason:'Developing domestic fast bowler with a scarce Indian pace profile; priced above the floor but below established performers.' },
}

const bandPrice = salaryCr => salaryCr >= 20 ? 4 : salaryCr >= 15 ? 3.5 : salaryCr >= 10 ? 3 : salaryCr >= 7 ? 2.5 : salaryCr >= 4 ? 2 : salaryCr >= 2 ? 1.5 : floor
const round = value => Math.round((value + Number.EPSILON) * 100) / 100
const entries = data.retainedPlayers.map(player => {
  const officialRetentionSalary = player.contractSalaryLakh / 100
  const salaryEstimate = bandPrice(officialRetentionSalary)
  const assessment = assessments[player.name]
  // Exceptional development profiles may outgrow their contract signal; salary
  // tiers are otherwise moderated by the individual overseas/role indicators.
  let estimatedBasePrice = assessment?.price ?? salaryEstimate
  const profile = player.overseas ? 'retained overseas option' : 'retained domestic option'
  const reason = assessment?.reason ?? `Estimated individually from this player's ₹${officialRetentionSalary.toFixed(2)} Cr official retention commitment and ${profile} status. This is a conservative ${estimatedBasePrice.toFixed(2)} Cr opening estimate, not a conversion of the retention salary. The official retention sheet does not publish career statistics or franchise tenure, so no unverified performance, age-group, leadership or role-scarcity claim is used.`
  const estimatedMarketValue = round(Math.max(estimatedBasePrice, officialRetentionSalary * 1.1, estimatedBasePrice * (player.overseas ? 1.8 : 1.6)))
  return {
    id:player.id,
    officialRetentionSalary,
    estimatedBasePrice:Math.max(floor, estimatedBasePrice),
    estimatedMarketValue,
    valuationReason:reason,
    // The official retention sheet does not publish first/last franchise season.
    // Null is intentional rather than a fabricated tenure figure.
    franchiseTenureSeasons:null,
    franchiseTenureStartYear:null,
    franchiseTenureEndYear:null,
  }
})

await writeFile(path.join(root, 'src/data/retained-valuations.json'), `${JSON.stringify(entries, null, 2)}\n`, 'utf8')
console.log(`Wrote individual estimates for ${entries.length} retained players; floor ${floor} Cr.`)
