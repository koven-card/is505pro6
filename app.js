const fileInput = document.querySelector('#file-input');
const metroSelect = document.querySelector('#metro-select');
const toast = document.querySelector('#toast');
let dataset = [];
let toastTimer;

const openUpload = () => fileInput.click();
document.querySelector('#open-upload').addEventListener('click', openUpload);
document.querySelector('#open-upload-2').addEventListener('click', openUpload);
fileInput.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = parseCsv(text);
    dataset = calculateRates(parsed);
    if (!dataset.length) throw new Error('No usable CPI observations found. Check that your CSV has dates, metro areas, and CPI values for both food categories.');
    populateMetros();
    renderDashboard();
    document.querySelector('#dataset-status').textContent = file.name;
    document.querySelector('#data-note').textContent = `${dataset.length.toLocaleString()} matched observations`;
    showToast(`Loaded ${dataset.length.toLocaleString()} observations from ${file.name}`);
  } catch (error) {
    showToast(error.message || 'Could not read this CSV.');
  } finally { fileInput.value = ''; }
});
metroSelect.addEventListener('change', renderDashboard);

function parseCsv(text) {
  const rows = csvRows(text.replace(/^\uFEFF/, ''));
  if (rows.length < 2) throw new Error('The CSV appears to be empty.');
  const headers = rows.shift().map((v) => norm(v));
  const idx = (predicates) => headers.findIndex((h) => predicates.some((p) => p.test(h)));
  const dateI = idx([/^date$/, /^period$/, /observation.?date/]);
  const areaI = idx([/msa/, /^metro/, /^area$/, /geographic.area/, /^region$/]);
  const valueI = idx([/^value$/, /^index$/, /^cpi$/, /observation.value/]);
  const homeI = idx([/^food.?at.?home$/, /^at.?home$/, /food.*home/, /grocery/]);
  const awayI = idx([/^food.?away/, /^away.?from.?home$/, /restaurant/, /food.*away/]);
  const seriesI = idx([/^series.?id$/, /^series$/, /^measure$/, /^category$/, /^item$/]);
  if (dateI < 0) throw new Error('Could not find a date column. Add a column named date or period.');
  const grouped = new Map();
  for (const row of rows) {
    const date = parseDate(row[dateI]);
    if (!date) continue;
    const area = areaI >= 0 ? (row[areaI] || '').trim() : 'All metro areas';
    const key = `${date}|${area}`;
    const item = grouped.get(key) || { date, area, home: null, away: null };
    if (homeI >= 0 && awayI >= 0) {
      item.home = number(row[homeI]); item.away = number(row[awayI]);
    } else if (valueI >= 0 && seriesI >= 0) {
      const series = norm(row[seriesI] || '');
      const value = number(row[valueI]);
      if (/away|restaurant|food.?service|dining/.test(series)) item.away = value;
      else if (/home|grocery|store/.test(series)) item.home = value;
    } else {
      throw new Error('Could not identify CPI columns. Use wide columns like food_at_home and food_away_from_home, or long columns named date, area, series, and value.');
    }
    grouped.set(key, item);
  }
  return [...grouped.values()].filter((r) => Number.isFinite(r.home) && Number.isFinite(r.away)).sort((a,b) => a.area.localeCompare(b.area) || a.date.localeCompare(b.date));
}

function csvRows(text) {
  const result = []; let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v.trim())) result.push(row);
      row = [];
    } else field += c;
  }
  row.push(field); if (row.some((v) => v.trim())) result.push(row);
  return result;
}
function norm(v) { return String(v ?? '').toLowerCase().trim().replace(/[ _-]+/g, ' ').replace(/[^a-z0-9 ]/g, '').trim(); }
function number(v) { const n = Number(String(v ?? '').replace(/[$,%\s]/g, '')); return Number.isFinite(n) && String(v).trim() !== '' ? n : null; }
function parseDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const d = new Date(raw.length === 7 ? `${raw}-01` : raw);
  return Number.isNaN(d.getTime()) ? null : `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`;
}
function calculateRates(rows) {
  const byArea = new Map();
  rows.forEach((r) => { if (!byArea.has(r.area)) byArea.set(r.area, new Map()); byArea.get(r.area).set(r.date, r); });
  const out = [];
  byArea.forEach((months, area) => {
    months.forEach((r) => {
      const [year, month] = r.date.split('-').map(Number);
      const priorKey = `${year - 1}-${String(month).padStart(2,'0')}`;
      const prior = months.get(priorKey);
      if (!prior || prior.home === 0 || prior.away === 0) return;
      out.push({ ...r, homeRate: (r.home / prior.home - 1) * 100, awayRate: (r.away / prior.away - 1) * 100 });
    });
  });
  return out.sort((a,b) => a.date.localeCompare(b.date) || a.area.localeCompare(b.area));
}
function populateMetros() {
  const areas = [...new Set(dataset.map((r) => r.area))].sort((a,b) => a.localeCompare(b));
  metroSelect.innerHTML = '<option value="*">All metro areas</option>' + areas.map((a) => `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`).join('');
  metroSelect.disabled = false;
}
function renderDashboard() {
  if (!dataset.length) return;
  const selected = metroSelect.value || '*';
  const subset = selected === '*' ? dataset : dataset.filter((r) => r.area === selected);
  const series = selected === '*' ? averageByDate(subset) : subset;
  const latest = [...series].sort((a,b) => b.date.localeCompare(a.date))[0];
  if (!latest) return;
  const gap = latest.awayRate - latest.homeRate;
  document.querySelector('#home-value').innerHTML = `${fmt(latest.homeRate)}<small>%</small>`;
  document.querySelector('#away-value').innerHTML = `${fmt(latest.awayRate)}<small>%</small>`;
  document.querySelector('#gap-value').innerHTML = `${gap > 0 ? '+' : ''}${fmt(gap)}<small>pp</small>`;
  document.querySelector('#gap-caption').textContent = gap > 0 ? 'Away rose faster' : gap < 0 ? 'At home rose faster' : 'Rates are even';
  document.querySelector('#last-date').textContent = formatDate(latest.date);
  document.querySelector('#metro-count').textContent = new Set(subset.map((r) => r.area)).size.toString();
  document.querySelector('#trend-sub').textContent = selected === '*' ? 'Average year-over-year change across metros' : `Year-over-year CPI change · ${selected}`;
  document.querySelector('#insight-main').textContent = `${Math.abs(gap).toFixed(1)} percentage points ${gap > 0 ? 'higher away from home' : gap < 0 ? 'higher at home' : 'apart'} in ${formatDate(latest.date)}.`;
  document.querySelector('#insight-copy').textContent = selected === '*' ? 'This is the average difference across metros with observations in the latest month.' : 'This compares the latest matched 12-month inflation rates in the selected metro area.';
  drawTrend(series);
  drawMetros(subset);
}
function averageByDate(rows) {
  const map = new Map();
  rows.forEach((r) => { const x = map.get(r.date) || {date:r.date,homeRate:0,awayRate:0,count:0}; x.homeRate += r.homeRate; x.awayRate += r.awayRate; x.count++; map.set(r.date,x); });
  return [...map.values()].map((x) => ({...x,homeRate:x.homeRate/x.count,awayRate:x.awayRate/x.count})).sort((a,b)=>a.date.localeCompare(b.date));
}
function drawTrend(rows) {
  const node = document.querySelector('#trend-chart');
  const sorted = [...rows].sort((a,b)=>a.date.localeCompare(b.date));
  if (sorted.length < 2) { node.innerHTML = '<div class="empty-chart"><strong>More observations needed</strong><span>At least two matched months are needed to draw a trend.</span></div>'; return; }
  const width = 720, height = 220, pad = {l:43,r:10,t:12,b:28};
  const vals = sorted.flatMap((r)=>[r.homeRate,r.awayRate]);
  let min = Math.floor(Math.min(...vals)), max = Math.ceil(Math.max(...vals));
  if (min === max) { min--; max++; }
  const x = (i) => pad.l + i*(width-pad.l-pad.r)/(sorted.length-1);
  const y = (v) => pad.t + (max-v)*(height-pad.t-pad.b)/(max-min);
  const path = (key) => sorted.map((r,i)=>`${i?'L':'M'}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(' ');
  const ticks = 4; let grid = '';
  for(let i=0;i<=ticks;i++){const v=min+(max-min)*i/ticks, yy=y(v);grid+=`<line class="grid-line" x1="${pad.l}" x2="${width-pad.r}" y1="${yy}" y2="${yy}"/><text class="axis-label" x="${pad.l-8}" y="${yy+3}" text-anchor="end">${v.toFixed(0)}%</text>`;}
  const dates = [0,Math.floor((sorted.length-1)/2),sorted.length-1];
  const labels = dates.map((i)=>`<text class="axis-label" x="${x(i)}" y="${height-5}" text-anchor="${i===0?'start':i===sorted.length-1?'end':'middle'}">${formatDate(sorted[i].date)}</text>`).join('');
  node.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Year over year CPI inflation rates over time">${grid}<path class="trend-home" d="${path('homeRate')}"/><path class="trend-away" d="${path('awayRate')}"/>${sorted.map((r,i)=>i===sorted.length-1?`<circle class="point-home" cx="${x(i)}" cy="${y(r.homeRate)}" r="4"/><circle class="point-away" cx="${x(i)}" cy="${y(r.awayRate)}" r="4"/>`: '').join('')}${labels}</svg>`;
}
function drawMetros(rows) {
  const node = document.querySelector('#metro-chart');
  const latestByArea = new Map();
  rows.forEach((r)=>{const old=latestByArea.get(r.area);if(!old||r.date>old.date)latestByArea.set(r.area,r);});
  const items=[...latestByArea.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20);
  if(!items.length){node.innerHTML='<div class="empty-table">No matched metro observations available.</div>';return;}
  const max=Math.max(1,...items.flatMap((r)=>[r.homeRate,r.awayRate]).map((v)=>Math.max(v,0)));
  node.innerHTML=items.map((r)=>`<div class="metro-row"><div class="metro-name" title="${escapeHtml(r.area)}">${escapeHtml(r.area)}</div><div class="bars"><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0,r.homeRate)/max*100}%"></div></div><div class="bar-track"><div class="bar-fill away" style="width:${Math.max(0,r.awayRate)/max*100}%"></div></div></div><div class="metro-rates">${fmt(r.homeRate)}%<br><b>${fmt(r.awayRate)}%</b></div></div>`).join('');
}
function fmt(n){return Number(n).toFixed(1)}
function formatDate(value){const [y,m]=value.split('-').map(Number);return new Date(Date.UTC(y,m-1,1)).toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'});}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function showToast(message){toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),4200);}
