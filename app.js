'use strict';
const menuToggle = document.getElementById('menuToggle');
const mainNav = document.getElementById('mainNav');
menuToggle.addEventListener('click', () => {
  const open = mainNav.classList.toggle('open');
  menuToggle.setAttribute('aria-expanded', String(open));
});
mainNav.querySelectorAll('a').forEach(link => link.addEventListener('click', () => {
  mainNav.classList.remove('open');
  menuToggle.setAttribute('aria-expanded', 'false');
}));
document.getElementById('year').textContent = new Date().getFullYear();

const form = document.getElementById('requestForm');
const topic = document.getElementById('topic');
const result = document.getElementById('requestResult');
const requestText = document.getElementById('requestText');
const copyStatus = document.getElementById('copyStatus');
let draft = '';
document.querySelectorAll('.service-btn').forEach(button => {
  button.addEventListener('click', () => {
    topic.value = button.closest('[data-topic]').dataset.topic;
    result.hidden = true;
    document.getElementById('customer').scrollIntoView({behavior:'smooth'});
    topic.focus({preventScroll:true});
  });
});
form.addEventListener('submit', event => {
  event.preventDefault();
  const info = new FormData(form);
  const kind = String(info.get('kind'));
  const service = String(info.get('topic'));
  const detail = String(info.get('message') || '').trim();
  const name = String(info.get('contactName') || '').trim();
  const contact = String(info.get('contactMethod') || '').trim();
  draft = ['नमस्ते JAI EKTA SANGH,', 'अनुरोध का प्रकार: '+kind, 'विषय: '+service, ...(name?['वयस्क संपर्क नाम: '+name]:[]), ...(contact?['संपर्क: '+contact]:[]), ...(detail?['विवरण: '+detail]:[]), 'कृपया आगे की प्रक्रिया की जानकारी दें।'].join('\n');
  requestText.textContent = draft;
  document.getElementById('requestWhatsapp').href = 'https://wa.me/919650632374?text='+encodeURIComponent(draft);
  document.getElementById('requestEmail').href = 'mailto:jaiektasangh@gmail.com?subject='+encodeURIComponent(kind+' - '+service)+'&body='+encodeURIComponent(draft);
  result.hidden = false; copyStatus.textContent = '';
  result.scrollIntoView({block:'nearest',behavior:'smooth'});
});
form.addEventListener('input', () => {result.hidden = true; copyStatus.textContent = '';});
form.addEventListener('reset', () => {result.hidden = true; draft = ''; copyStatus.textContent = '';});
document.getElementById('copyRequest').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(draft); copyStatus.textContent = 'संदेश कॉपी किया गया।'; }
  catch { copyStatus.textContent = 'कॉपी करने के लिए ऊपर का संदेश चुनें और कॉपी करें।'; }
});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
