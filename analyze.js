const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const STATEMENTS_DIR = path.join(__dirname, 'statements');
const RECEIPTS_DIR = path.join(__dirname, 'receipts');
const DATA_FILE = path.join(__dirname, 'data.json');
const REPORT_FILE = path.join(__dirname, 'report.html');

// Ensure directories exist
[STATEMENTS_DIR, RECEIPTS_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// ============ CATEGORIES ============
const CATEGORIES = {
  'Grocery': { coarse: 'Needs', color: '#4ade80' },
  'Dining': { coarse: 'Wants', color: '#fb923c' },
  'Transportation': { coarse: 'Needs', color: '#38bdf8' },
  'Gas': { coarse: 'Needs', color: '#06b6d4' },
  'Shopping - Household': { coarse: 'Needs', color: '#a78bfa' },
  'Shopping - Personal': { coarse: 'Wants', color: '#f472b6' },
  'Shopping - Kids': { coarse: 'Needs', color: '#c084fc' },
  'Education': { coarse: 'Needs', color: '#60a5fa' },
  'Entertainment': { coarse: 'Wants', color: '#fbbf24' },
  'Subscriptions': { coarse: 'Wants', color: '#f97316' },
  'Health / Medical': { coarse: 'Needs', color: '#34d399' },
  'Utilities': { coarse: 'Needs', color: '#94a3b8' },
  'Insurance': { coarse: 'Needs', color: '#64748b' },
  'Gifts': { coarse: 'Wants', color: '#e879f9' },
  'Personal Care': { coarse: 'Wants', color: '#fb7185' },
  'Travel': { coarse: 'Wants', color: '#2dd4bf' },
  'Fees / Interest': { coarse: 'Needs', color: '#ef4444' },
  'Payment / Credit': { coarse: 'Savings', color: '#22d3ee' },
  'Other': { coarse: 'Wants', color: '#6b7280' },
};

const MERCHANT_RULES = [
  { pattern: /wholefds|whole foods|trader joe|aldi|costco|wegmans|shoprite|stop.?shop|food.?lion|kroger|publix|h.?mart|hmart|ranch ?99|mitsuwa|key ?food|lidl|bj'?s|safeway|giant|food ?bazaar/i, category: 'Grocery' },
  { pattern: /shell|exxon|mobil|chevron|bp |sunoco|wawa|speedway|citgo|cumberland|pilot|racetrac|circle ?k|quik ?trip/i, category: 'Gas' },
  { pattern: /mcdonald|starbucks|chipotle|chick.?fil|wendy|burger|taco bell|dunkin|panera|domino|pizza|sushi|ramen|diner|restaurant|grubhub|doordash|uber ?eats|postmates|seamless|caviar|panda express|popeye|subway|shake shack/i, category: 'Dining' },
  { pattern: /uber (?!eats)|lyft|taxi|parking|metro|transit|turnpike|toll|ezpass|nj ?transit|path|mta/i, category: 'Transportation' },
  { pattern: /audible|kindle|udemy|coursera|school|tuition|book|textbook|chegg|college|university|tutor/i, category: 'Education' },
  { pattern: /netflix|hulu|disney|spotify|apple ?music|youtube|playstation|xbox|nintendo|steam|movie|cinema|amc|regal|hbo|paramount/i, category: 'Entertainment' },
  { pattern: /prime|membership|subscription|recurring|icloud|google ?storage|dropbox|adobe|microsoft ?365/i, category: 'Subscriptions' },
  { pattern: /pharmacy|cvs|walgreen|rite ?aid|doctor|medical|dental|vision|hospital|urgent|copay|healthcar/i, category: 'Health / Medical' },
  { pattern: /electric|gas.*utility|water.*bill|internet|comcast|verizon|t-?mobile|at&t|sprint|xfinity|pseg|coned/i, category: 'Utilities' },
  { pattern: /insurance|geico|state ?farm|allstate|progressive|liberty/i, category: 'Insurance' },
  { pattern: /amazon|target|walmart|ikea|home ?depot|lowes|bed ?bath|marshalls|tj ?maxx|ross|dollar/i, category: 'Shopping - Household' },
  { pattern: /sephora|ulta|nike|adidas|zara|h&m|uniqlo|gap|old ?navy|nordstrom|macys|bloomingdale/i, category: 'Shopping - Personal' },
  { pattern: /airline|united|delta|american air|southwest|jetblue|hotel|marriott|hilton|airbnb|booking\.com|expedia/i, category: 'Travel' },
  { pattern: /interest|fee|finance charge|late fee|annual fee/i, category: 'Fees / Interest' },
  { pattern: /payment.*thank|autopay|online payment|credit/i, category: 'Payment / Credit' },
];

const NEEDS_BREAKDOWN = /costco|target|walmart|bj'?s/i;

function categorize(merchant) {
  for (const rule of MERCHANT_RULES) {
    if (rule.pattern.test(merchant)) return rule.category;
  }
  return 'Other';
}

function autoNecessary(cat) {
  const c = CATEGORIES[cat];
  if (!c) return 'maybe';
  return c.coarse === 'Needs' ? 'yes' : c.coarse === 'Savings' ? 'yes' : 'no';
}

// ============ CSV PARSING ============
function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ',' && !inQuotes) { result.push(current.trim()); current = ''; }
    else current += ch;
  }
  result.push(current.trim());
  return result;
}

function parseDate(str) {
  if (!str) return null;
  str = str.replace(/"/g, '').trim();
  let m;
  if ((m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/))) {
    const yr = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${yr}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  if ((m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return str;
  return null;
}

function detectIssuer(header) {
  const h = header.toLowerCase();
  if (h.includes('reference') && h.includes('amount')) return 'amex';
  if (h.includes('post date') && h.includes('type')) return 'chase';
  if (h.includes('trans. date') || h.includes('trans date')) return 'discover';
  if (h.includes('status') && h.includes('debit')) return 'citi';
  if (h.includes('card no')) return 'capitalone';
  // Try FNBO: typically Date,Description,Amount or similar simple format
  if (h.split(',').length <= 4 && h.includes('date')) return 'fnbo';
  return null;
}

const PARSERS = {
  amex(cols) {
    if (cols.length < 3) return null;
    let date, merchant, amount;
    if (cols.length >= 4) { date = parseDate(cols[0]); merchant = cols[3] || cols[1]; amount = parseFloat(cols[2]); }
    else { date = parseDate(cols[0]); merchant = cols[1]; amount = parseFloat(cols[2]); }
    if (!date || isNaN(amount)) return null;
    return { date, merchant, amount, card: 'Amex' };
  },
  chase(cols) {
    if (cols.length < 6) return null;
    const date = parseDate(cols[0]);
    const merchant = cols[2] || '';
    const amount = -parseFloat(cols[5]);
    if (!date || isNaN(amount)) return null;
    return { date, merchant, amount, card: 'Chase' };
  },
  discover(cols) {
    if (cols.length < 4) return null;
    const date = parseDate(cols[0]);
    const merchant = cols[2] || '';
    const amount = parseFloat(cols[3]);
    if (!date || isNaN(amount)) return null;
    return { date, merchant, amount, card: 'Discover' };
  },
  citi(cols) {
    if (cols.length < 4) return null;
    const date = parseDate(cols[1]);
    const merchant = cols[2] || '';
    const debit = parseFloat(cols[3]) || 0;
    const credit = parseFloat(cols[4]) || 0;
    const amount = debit || -credit;
    if (!date || amount === 0) return null;
    return { date, merchant, amount, card: 'Citi' };
  },
  fnbo(cols) {
    if (cols.length < 3) return null;
    const date = parseDate(cols[0]);
    const merchant = cols[1] || '';
    const amount = parseFloat(cols[2]);
    if (!date || isNaN(amount)) return null;
    return { date, merchant, amount, card: 'FNBO' };
  },
  capitalone(cols) {
    if (cols.length < 5) return null;
    const date = parseDate(cols[0]);
    const merchant = cols[3] || '';
    const debit = parseFloat(cols[5]) || 0;
    const credit = parseFloat(cols[6]) || 0;
    const amount = debit || -credit;
    if (!date || amount === 0) return null;
    return { date, merchant, amount, card: 'Capital One' };
  },
};

// ============ MAIN LOGIC ============
function loadExistingData() {
  if (fs.existsSync(DATA_FILE)) {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  }
  return [];
}

function isDuplicate(txns, t) {
  return txns.some(x => x.date === t.date && x.merchant === t.merchant && Math.abs(x.amount - t.amount) < 0.01);
}

function processStatements() {
  const txns = loadExistingData();
  const csvFiles = fs.readdirSync(STATEMENTS_DIR).filter(f => f.toLowerCase().endsWith('.csv'));

  if (csvFiles.length === 0) {
    console.log('\n  No CSV files found in statements/ folder.');
    console.log('  Download CSV exports from your credit card accounts and save them there.\n');
    return txns;
  }

  let totalAdded = 0;
  let totalSkipped = 0;

  console.log('\n  Processing CSV files...\n');

  for (const file of csvFiles) {
    const filePath = path.join(STATEMENTS_DIR, file);
    const text = fs.readFileSync(filePath, 'utf8');
    const lines = text.split('\n').filter(l => l.trim());

    if (lines.length < 2) {
      console.log(`  [SKIP] ${file} — empty or no data rows`);
      continue;
    }

    const issuer = detectIssuer(lines[0]);
    if (!issuer || !PARSERS[issuer]) {
      console.log(`  [SKIP] ${file} — could not detect card type`);
      continue;
    }

    const parser = PARSERS[issuer];
    let added = 0, skipped = 0;

    for (let i = 1; i < lines.length; i++) {
      const cols = parseCSVLine(lines[i]);
      const parsed = parser(cols);
      if (!parsed || parsed.amount <= 0) continue;

      parsed.merchant = parsed.merchant.trim();
      if (isDuplicate(txns, parsed)) { skipped++; continue; }

      const cat = categorize(parsed.merchant);
      txns.push({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + i,
        date: parsed.date,
        merchant: parsed.merchant,
        amount: parsed.amount,
        items: '',
        card: parsed.card,
        category: cat,
        coarse: CATEGORIES[cat]?.coarse || 'Wants',
        necessary: autoNecessary(cat),
        whom: 'household',
        notes: '',
        source: file,
        needsBreakdown: NEEDS_BREAKDOWN.test(parsed.merchant),
      });
      added++;
    }

    totalAdded += added;
    totalSkipped += skipped;
    const icon = added > 0 ? '✓' : '—';
    console.log(`  [${icon}] ${file} (${issuer.toUpperCase()}) — ${added} added, ${skipped} duplicates`);
  }

  console.log(`\n  Total: ${totalAdded} new transactions added, ${totalSkipped} duplicates skipped`);
  console.log(`  Database now has ${txns.length} transactions\n`);

  // Save
  fs.writeFileSync(DATA_FILE, JSON.stringify(txns, null, 2));
  return txns;
}

// ============ HTML REPORT GENERATION ============
function generateReport(txns) {
  // Group by month
  const months = {};
  txns.forEach(t => {
    if (t.amount <= 0) return;
    const m = t.date.slice(0, 7);
    if (!months[m]) months[m] = [];
    months[m].push(t);
  });

  const sortedMonths = Object.keys(months).sort().reverse();
  const categoriesJSON = JSON.stringify(CATEGORIES);
  const txnsJSON = JSON.stringify(txns.filter(t => t.amount > 0));

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Finance Report</title>
<style>
:root { --bg:#0f172a; --surface:#1e293b; --surface2:#334155; --border:#475569; --text:#f1f5f9; --text2:#94a3b8; --accent:#38bdf8; --green:#4ade80; --red:#f87171; --orange:#fb923c; }
* { margin:0; padding:0; box-sizing:border-box; }
body { font-family:'Segoe UI',system-ui,sans-serif; background:var(--bg); color:var(--text); min-height:100vh; }
.header { background:var(--surface); border-bottom:1px solid var(--border); padding:16px 24px; display:flex; align-items:center; justify-content:space-between; }
.header h1 { font-size:20px; font-weight:600; }
.header h1 span { color:var(--accent); }
.header .meta { font-size:13px; color:var(--text2); }
.container { max-width:1400px; margin:0 auto; padding:20px; }
.tabs { display:flex; gap:4px; margin-bottom:20px; background:var(--surface); border-radius:8px; padding:4px; width:fit-content; }
.tab { padding:8px 20px; border-radius:6px; cursor:pointer; font-size:14px; color:var(--text2); border:none; background:none; }
.tab.active { background:var(--accent); color:var(--bg); font-weight:600; }
.tab:hover:not(.active) { color:var(--text); background:var(--surface2); }
.tab-content { display:none; }
.tab-content.active { display:block; }
.month-bar { display:flex; flex-wrap:wrap; gap:4px; margin-bottom:16px; background:var(--surface); border-radius:8px; padding:8px; }
.month-btn { padding:6px 14px; border-radius:6px; cursor:pointer; font-size:13px; color:var(--text2); border:none; background:none; }
.month-btn.active { background:var(--accent); color:var(--bg); font-weight:600; }
.month-btn:hover:not(.active) { background:var(--surface2); color:var(--text); }
.summary-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:16px; margin-bottom:24px; }
.card { background:var(--surface); border-radius:12px; padding:20px; border:1px solid var(--border); }
.card .label { font-size:12px; color:var(--text2); text-transform:uppercase; letter-spacing:1px; margin-bottom:4px; }
.card .value { font-size:28px; font-weight:700; }
.card .sub { font-size:13px; color:var(--text2); margin-top:4px; }
.charts-grid { display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-bottom:24px; }
.chart-box { background:var(--surface); border-radius:12px; padding:20px; border:1px solid var(--border); }
.chart-box h3 { font-size:15px; margin-bottom:16px; color:var(--text2); }
table { width:100%; border-collapse:collapse; background:var(--surface); border-radius:12px; overflow:hidden; }
thead { background:var(--surface2); }
th { padding:12px 16px; text-align:left; font-size:12px; text-transform:uppercase; letter-spacing:1px; color:var(--text2); cursor:pointer; }
th:hover { color:var(--text); }
td { padding:10px 16px; border-top:1px solid var(--border); font-size:14px; }
tr:hover td { background:rgba(56,189,248,0.05); }
.badge { display:inline-block; padding:2px 8px; border-radius:4px; font-size:12px; font-weight:500; }
.badge.needs { background:rgba(74,222,128,0.15); color:var(--green); }
.badge.wants { background:rgba(251,146,60,0.15); color:var(--orange); }
.badge.savings { background:rgba(56,189,248,0.15); color:var(--accent); }
.cat-tag { display:inline-block; padding:2px 8px; border-radius:4px; font-size:12px; background:var(--surface2); }
.table-controls { display:flex; gap:12px; margin-bottom:12px; flex-wrap:wrap; }
.table-controls input,.table-controls select { padding:8px 12px; border-radius:6px; border:1px solid var(--border); background:var(--surface2); color:var(--text); font-size:14px; }
.table-controls input { flex:1; min-width:200px; }
.reco-box { background:var(--surface); border-radius:12px; padding:24px; border:1px solid var(--border); margin-bottom:20px; }
.reco-box h3 { margin-bottom:12px; }
.reco-item { padding:12px 0; border-bottom:1px solid var(--border); }
.reco-item:last-child { border-bottom:none; }
.reco-item .reco-title { font-weight:600; margin-bottom:4px; }
.reco-item .reco-desc { color:var(--text2); font-size:14px; line-height:1.6; }
.reco-save { color:var(--green); font-weight:600; font-size:14px; margin-top:4px; }
.alert { border-radius:12px; padding:20px; margin-bottom:20px; border:1px solid var(--accent); background:rgba(56,189,248,0.1); }
.alert h4 { margin-bottom:8px; }
.alert .desc { font-size:14px; color:var(--text2); }
.amount { font-weight:600; text-align:right; }
.amount.debit { color:var(--red); }
.empty { text-align:center; padding:60px 20px; color:var(--text2); }
@media (max-width:768px) { .charts-grid { grid-template-columns:1fr; } .summary-cards { grid-template-columns:repeat(2,1fr); } }
</style>
</head>
<body>
<div class="header">
  <h1>Family <span>Finance Report</span></h1>
  <div class="meta">Generated: ${new Date().toLocaleDateString('en-US', { year:'numeric', month:'long', day:'numeric', hour:'2-digit', minute:'2-digit' })} | ${txns.filter(t=>t.amount>0).length} transactions</div>
</div>
<div class="container">
  <div class="tabs">
    <button class="tab active" onclick="switchTab('dashboard')">Dashboard</button>
    <button class="tab" onclick="switchTab('transactions')">Transactions</button>
    <button class="tab" onclick="switchTab('recommendations')">Recommendations</button>
  </div>
  <div id="tab-dashboard" class="tab-content active">
    <div id="month-bar" class="month-bar"></div>
    <div id="summary-cards" class="summary-cards"></div>
    <div class="charts-grid">
      <div class="chart-box"><h3>Spending by Category</h3><canvas id="chart-cat"></canvas></div>
      <div class="chart-box"><h3>Needs vs Wants</h3><canvas id="chart-coarse"></canvas></div>
      <div class="chart-box"><h3>Daily Spending</h3><canvas id="chart-daily"></canvas></div>
      <div class="chart-box"><h3>By Card</h3><canvas id="chart-card"></canvas></div>
    </div>
  </div>
  <div id="tab-transactions" class="tab-content">
    <div id="txn-month-bar" class="month-bar"></div>
    <div class="table-controls">
      <input type="text" id="search" placeholder="Search merchant, items, notes..." oninput="render()">
      <select id="f-coarse" onchange="render()"><option value="">All Types</option><option value="Needs">Needs</option><option value="Wants">Wants</option><option value="Savings">Savings</option></select>
      <select id="f-cat" onchange="render()"><option value="">All Categories</option></select>
      <select id="f-card" onchange="render()"><option value="">All Cards</option></select>
      <select id="f-nec" onchange="render()"><option value="">All</option><option value="yes">Necessary</option><option value="no">Not Necessary</option></select>
      <select id="f-whom" onchange="render()"><option value="">Everyone</option><option value="household">Household</option><option value="personal">Personal</option><option value="kids">Kids</option></select>
    </div>
    <div id="txn-table"></div>
  </div>
  <div id="tab-recommendations" class="tab-content">
    <div id="reco-month-bar" class="month-bar"></div>
    <div id="reco"></div>
  </div>
</div>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4"></script>
<script>
const CATS = ${categoriesJSON};
const allTxns = ${txnsJSON};
let currentMonth = allTxns.length ? allTxns.sort((a,b)=>b.date.localeCompare(a.date))[0].date.slice(0,7) : new Date().toISOString().slice(0,7);
let charts = {};

function getMonths() {
  const s = new Set();
  allTxns.forEach(t => s.add(t.date.slice(0,7)));
  return [...s].sort();
}

function getTxns() {
  if (currentMonth==='all') return allTxns;
  return allTxns.filter(t => t.date.startsWith(currentMonth));
}

function monthBar(id) {
  const ms = getMonths();
  const el = document.getElementById(id);
  if (!el) return;
  el.innerHTML = ms.map(m => {
    const l = new Date(m+'-01').toLocaleDateString('en-US',{year:'numeric',month:'short'});
    return '<button class="month-btn '+(m===currentMonth?'active':'')+'" onclick="selMonth(\\''+m+'\\')">'+l+'</button>';
  }).join('') + '<button class="month-btn" style="margin-left:auto;color:var(--accent);" onclick="selMonth(\\'all\\')">All Time</button>';
}

function selMonth(m) { currentMonth=m; renderAll(); }

function switchTab(n) {
  document.querySelectorAll('.tab-content').forEach(t=>t.classList.remove('active'));
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
  document.getElementById('tab-'+n).classList.add('active');
  event.target.classList.add('active');
  renderAll();
}

function renderAll() {
  monthBar('month-bar'); monthBar('txn-month-bar'); monthBar('reco-month-bar');
  renderDash(); render(); renderReco(); updateFilters();
}

function renderDash() {
  const txns=getTxns();
  const total=txns.reduce((s,t)=>s+t.amount,0);
  const needs=txns.filter(t=>t.coarse==='Needs').reduce((s,t)=>s+t.amount,0);
  const wants=txns.filter(t=>t.coarse==='Wants').reduce((s,t)=>s+t.amount,0);
  const unnec=txns.filter(t=>t.necessary==='no').reduce((s,t)=>s+t.amount,0);

  document.getElementById('summary-cards').innerHTML=
    '<div class="card"><div class="label">Total Spending</div><div class="value" style="color:var(--accent)">$'+total.toFixed(2)+'</div><div class="sub">'+txns.length+' transactions</div></div>'+
    '<div class="card"><div class="label">Needs</div><div class="value" style="color:var(--green)">$'+needs.toFixed(2)+'</div><div class="sub">'+(total>0?((needs/total)*100).toFixed(0):0)+'% of total</div></div>'+
    '<div class="card"><div class="label">Wants</div><div class="value" style="color:var(--orange)">$'+wants.toFixed(2)+'</div><div class="sub">'+(total>0?((wants/total)*100).toFixed(0):0)+'% of total</div></div>'+
    '<div class="card"><div class="label">Unnecessary</div><div class="value" style="color:var(--red)">$'+unnec.toFixed(2)+'</div><div class="sub">Could save this</div></div>';

  // Charts
  const catT={};txns.forEach(t=>{catT[t.category]=(catT[t.category]||0)+t.amount;});
  const catL=Object.keys(catT).sort((a,b)=>catT[b]-catT[a]);
  mkChart('chart-cat','doughnut',{labels:catL,datasets:[{data:catL.map(l=>catT[l]),backgroundColor:catL.map(l=>CATS[l]?.color||'#6b7280'),borderWidth:0}]},{plugins:{legend:{position:'right',labels:{color:'#f1f5f9',font:{size:11},padding:8}}}});

  const co={Needs:0,Wants:0,Savings:0};txns.forEach(t=>{co[t.coarse]=(co[t.coarse]||0)+t.amount;});
  mkChart('chart-coarse','doughnut',{labels:['Needs','Wants','Savings'],datasets:[{data:[co.Needs,co.Wants,co.Savings],backgroundColor:['#4ade80','#fb923c','#38bdf8'],borderWidth:0}]},{plugins:{legend:{position:'right',labels:{color:'#f1f5f9',font:{size:12}}}}});

  const dT={};txns.forEach(t=>{const d=t.date.slice(8,10);dT[d]=(dT[d]||0)+t.amount;});
  const mStr=currentMonth==='all'?new Date().toISOString().slice(0,7):currentMonth;
  const dim=new Date(parseInt(mStr.slice(0,4)),parseInt(mStr.slice(5,7)),0).getDate();
  const dL=Array.from({length:dim},(_,i)=>String(i+1).padStart(2,'0'));
  mkChart('chart-daily','bar',{labels:dL,datasets:[{label:'$',data:dL.map(d=>dT[d]||0),backgroundColor:'#38bdf8',borderRadius:4}]},{scales:{y:{ticks:{color:'#94a3b8',callback:v=>'$'+v},grid:{color:'#334155'}},x:{ticks:{color:'#94a3b8',maxRotation:0},grid:{display:false}}},plugins:{legend:{display:false}}});

  const crT={};txns.forEach(t=>{crT[t.card]=(crT[t.card]||0)+t.amount;});
  const crL=Object.keys(crT).sort((a,b)=>crT[b]-crT[a]);
  const crC=['#38bdf8','#4ade80','#fb923c','#a78bfa','#f472b6','#fbbf24'];
  mkChart('chart-card','doughnut',{labels:crL,datasets:[{data:crL.map(l=>crT[l]),backgroundColor:crC.slice(0,crL.length),borderWidth:0}]},{plugins:{legend:{position:'right',labels:{color:'#f1f5f9',font:{size:12}}}}});
}

function mkChart(id,type,data,opts={}) {
  const ctx=document.getElementById(id);if(!ctx)return;
  if(charts[id])charts[id].destroy();
  charts[id]=new Chart(ctx,{type,data,options:{responsive:true,maintainAspectRatio:type==='bar',...opts}});
}

function render() {
  const s=(document.getElementById('search')?.value||'').toLowerCase();
  const fC=document.getElementById('f-coarse')?.value||'';
  const fCat=document.getElementById('f-cat')?.value||'';
  const fCr=document.getElementById('f-card')?.value||'';
  const fN=document.getElementById('f-nec')?.value||'';
  const fW=document.getElementById('f-whom')?.value||'';

  let t=getTxns().sort((a,b)=>b.date.localeCompare(a.date));
  if(s) t=t.filter(x=>(x.merchant+x.items+x.notes+x.category).toLowerCase().includes(s));
  if(fC) t=t.filter(x=>x.coarse===fC);
  if(fCat) t=t.filter(x=>x.category===fCat);
  if(fCr) t=t.filter(x=>x.card===fCr);
  if(fN) t=t.filter(x=>x.necessary===fN);
  if(fW) t=t.filter(x=>x.whom===fW);

  if(!t.length){document.getElementById('txn-table').innerHTML='<div class="empty"><h3>No transactions found</h3></div>';return;}

  const tot=t.reduce((s,x)=>s+x.amount,0);
  let h='<div style="margin-bottom:8px;font-size:14px;color:var(--text2)">'+t.length+' transactions — Total: <strong style="color:var(--text)">$'+tot.toFixed(2)+'</strong></div>';
  h+='<table><thead><tr><th>Date</th><th>Merchant</th><th>Items / Details</th><th>Card</th><th>Category</th><th>Type</th><th>Nec?</th><th>For</th><th style="text-align:right">Amount</th></tr></thead><tbody>';
  t.forEach(x=>{
    const ni=x.necessary==='yes'?'\\u2705':x.necessary==='no'?'\\u274C':'\\u2753';
    const wi={household:'\\ud83c\\udfe0',personal:'\\ud83d\\udc64',kids:'\\ud83d\\udc76',shared:'\\ud83d\\udc65'}[x.whom]||'';
    h+='<tr><td>'+x.date+'</td><td>'+esc(x.merchant)+'</td><td style="max-width:250px;font-size:13px;color:var(--text2)"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="'+esc(x.items||'')+'">'+(x.items||'—')+'</div>'+(x.notes?'<div style="font-size:11px;margin-top:2px">Note: '+esc(x.notes)+'</div>':'')+'</td><td>'+esc(x.card)+'</td><td><span class="cat-tag">'+x.category+'</span></td><td><span class="badge '+x.coarse.toLowerCase()+'">'+x.coarse+'</span></td><td style="text-align:center">'+ni+'</td><td>'+wi+' '+x.whom+'</td><td class="amount debit">$'+x.amount.toFixed(2)+'</td></tr>';
  });
  h+='</tbody></table>';
  document.getElementById('txn-table').innerHTML=h;
}

function esc(s){const d=document.createElement('div');d.textContent=s;return d.innerHTML;}

function updateFilters(){
  const cats=[...new Set(allTxns.map(t=>t.category))].sort();
  const cards=[...new Set(allTxns.map(t=>t.card))].sort();
  const fc=document.getElementById('f-cat');
  if(fc){const v=fc.value;fc.innerHTML='<option value="">All Categories</option>'+cats.map(c=>'<option value="'+c+'"'+(c===v?' selected':'')+'>'+c+'</option>').join('');}
  const fcr=document.getElementById('f-card');
  if(fcr){const v=fcr.value;fcr.innerHTML='<option value="">All Cards</option>'+cards.map(c=>'<option value="'+c+'"'+(c===v?' selected':'')+'>'+c+'</option>').join('');}
}

function renderReco(){
  const txns=getTxns();
  if(!txns.length){document.getElementById('reco').innerHTML='<div class="empty"><h3>No data</h3></div>';return;}
  const total=txns.reduce((s,t)=>s+t.amount,0);
  const needs=txns.filter(t=>t.coarse==='Needs').reduce((s,t)=>s+t.amount,0);
  const wants=txns.filter(t=>t.coarse==='Wants').reduce((s,t)=>s+t.amount,0);
  const unnec=txns.filter(t=>t.necessary==='no');
  const unnecT=unnec.reduce((s,t)=>s+t.amount,0);
  const subs=txns.filter(t=>t.category==='Subscriptions'||t.category==='Entertainment');
  const subT=subs.reduce((s,t)=>s+t.amount,0);
  const dining=txns.filter(t=>t.category==='Dining');
  const dinT=dining.reduce((s,t)=>s+t.amount,0);
  const nd=txns.filter(t=>(!t.items||!t.items.length)&&/costco|target|walmart|amazon|bj/i.test(t.merchant));
  const mT={};txns.forEach(t=>{mT[t.merchant]=(mT[t.merchant]||0)+t.amount;});
  const top=Object.entries(mT).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const np=total>0?(needs/total*100).toFixed(0):0;
  const wp=total>0?(wants/total*100).toFixed(0):0;

  let h='';
  if(nd.length>0){
    h+='<div class="alert"><h4>'+nd.length+' transactions need item details</h4><div class="desc">Amazon, Costco, Target, or Walmart purchases where we don\\'t know what was bought. Add details in data.json to better classify spending.</div></div>';
  }
  h+='<div class="reco-box"><h3>Monthly Summary</h3><div class="reco-item"><div class="reco-title">50/30/20 Rule (50% Needs, 30% Wants, 20% Savings)</div><div class="reco-desc">Your split: <strong>Needs '+np+'%</strong> / <strong>Wants '+wp+'%</strong><br>'+(parseInt(np)>50?'\\u26a0\\ufe0f Needs exceeds 50%. Review for optimization.':'\\u2705 Needs is within range.')+(parseInt(wp)>30?'<br>\\u26a0\\ufe0f Wants exceeds 30%. Consider cutting discretionary spending.':'<br>\\u2705 Wants is within range.')+'</div></div></div>';

  h+='<div class="reco-box"><h3>Saving Opportunities</h3>';
  if(unnec.length>0){h+='<div class="reco-item"><div class="reco-title">Unnecessary Spending</div><div class="reco-desc">'+unnec.map(t=>'\\u2022 '+t.merchant+' — $'+t.amount.toFixed(2)+' ('+t.category+')'+(t.items?' — '+t.items:'')).join('<br>')+'</div><div class="reco-save">Potential savings: $'+unnecT.toFixed(2)+'</div></div>';}
  else{h+='<div class="reco-item"><div class="reco-desc">No unnecessary spending found — great job!</div></div>';}
  if(subT>50){h+='<div class="reco-item"><div class="reco-title">Subscription Check</div><div class="reco-desc">Subscriptions & entertainment total $'+subT.toFixed(2)+'. Review each:<br>'+subs.map(t=>'\\u2022 '+t.merchant+' — $'+t.amount.toFixed(2)).join('<br>')+'</div></div>';}
  if(dinT>200){h+='<div class="reco-item"><div class="reco-title">Dining Spending</div><div class="reco-desc">Dining out totals $'+dinT.toFixed(2)+'. Try cooking at home more.</div><div class="reco-save">Est. savings: $'+(dinT*0.3).toFixed(2)+'</div></div>';}
  h+='</div>';

  h+='<div class="reco-box"><h3>Top Merchants</h3>'+top.map(([m,v],i)=>'<div class="reco-item"><div class="reco-title">#'+(i+1)+' '+m+'</div><div class="reco-desc">$'+v.toFixed(2)+' ('+(v/total*100).toFixed(1)+'% of total)</div></div>').join('')+'</div>';

  h+='<div class="reco-box" style="border-color:var(--accent)"><h3>Conclusion & Recommendations</h3><div class="reco-item"><div class="reco-desc" style="font-size:15px;line-height:1.6">Total spending: <strong>$'+total.toFixed(2)+'</strong><br>Needs: $'+needs.toFixed(2)+' | Wants: $'+wants.toFixed(2)+'<br>Unnecessary: $'+unnecT.toFixed(2)+'<br><br><strong>Recommendations:</strong><br>'+(unnecT>0?'1. Review '+unnec.length+' unnecessary transactions<br>':'')+(subT>50?'2. Audit subscriptions<br>':'')+(dinT>200?'3. Reduce dining out<br>':'')+(nd.length>0?'4. Add item details to '+nd.length+' Amazon/Costco/Target transactions<br>':'')+'Keep tracking — awareness is the first step!</div></div></div>';

  document.getElementById('reco').innerHTML=h;
}

document.addEventListener('DOMContentLoaded',()=>{renderAll();});
</script>
</body>
</html>`;

  fs.writeFileSync(REPORT_FILE, html);
  console.log(`  Report saved to: ${REPORT_FILE}`);
  return REPORT_FILE;
}

// ============ RUN ============
console.log('\n  ═══════════════════════════════════════');
console.log('  Family Finance Tracker');
console.log('  ═══════════════════════════════════════');

const txns = processStatements();
const reportPath = generateReport(txns);

// Open in browser
try {
  execSync(`start "" "${reportPath}"`, { stdio: 'ignore' });
  console.log('  Report opened in browser!\n');
} catch (e) {
  console.log(`  Open this file in your browser: ${reportPath}\n`);
}
