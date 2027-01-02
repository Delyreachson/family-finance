// Family Finance - Supabase connection settings
const SUPABASE_URL = 'https://ludrupofaaeqmqzvhvox.supabase.co';
// IMPORTANT: paste the same sb_publishable_ key from your currently working app.js here.
// Never use a service_role or secret key in a browser app.
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_wk15NsgFvDCkZbUuHVeyWg_YEHveiFp';
const $ = (id) => document.getElementById(id);

let db = null, charts = {financeChart:null,dashboardFinanceChart:null}, allTransactions = [], allCategories = [], categoryChannel = null, editingTransactionId = null;
const DAILY_EXPENSE_NOTIFICATION_SETTING_KEY = 'daily_expense_notification';
const DAILY_EXPENSE_NOTIFICATION_TIME = '19:00';
const DAILY_EXPENSE_NOTIFICATION_TIMEZONE = 'Asia/Phnom_Penh';
// Public VAPID key is intentionally configured after the matching private key is added to Supabase Edge Function secrets.
const DAILY_EXPENSE_VAPID_PUBLIC_KEY = 'BF4uFcJjMjmLjKLH4m64K9MebNE25mc7VVlHyPNK0L-DZFqwl0xCFwmIn-PHNqGYzppgiRqfsTyxFFEBXXqD6jQ';
let dailyExpenseNotificationSettings = {enabled:false,time:DAILY_EXPENSE_NOTIFICATION_TIME,timezone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE};

let savingsGoalsData = [], savingsGoalContributionsData = [], editingSavingsGoalId = null;
// Independent pagination for the income and expense Category Settings tables.
let categoryTablePages={income:1,expense:1};
const CATEGORY_TABLE_PAGE_SIZE=5;
// Coalesce overlapping reads and avoid refetching unchanged savings data on every page visit.
let savingsGoalsLoadPromise=null,savingsGoalsReloadPending=false,savingsGoalsLastLoadedAt=0;
let savingsContributionPage = 1;
let savingsCalendarMonth = localDate(new Date()).slice(0,7);
let selectedSavingsDate = null;
function getResponsivePaginationPageSize(){return window.matchMedia('(max-width: 760px)').matches?5:10;}
let lastResponsivePaginationPageSize=getResponsivePaginationPageSize();
let savingsPeriodReportPages = {savings:1,dashboardSavings:1};
let transactionPage = 1;
// Date inputs show today's date initially, but do not filter until the user selects a date.
let transactionDateFilterActive = false;
let dailyTransactionPage = 1;
let calendarMonth = localDate(new Date()).slice(0,7);
let selectedActivityDate = localDate(new Date());

// Theme preference is stored locally on this device; it does not affect family data.
const THEME_STORAGE_KEY = 'family-finance-theme';
function syncBrowserChromeTheme(theme){
 const dark = theme === 'dark';
 const color = dark ? '#142b43' : '#d9edff';
 const themeMeta = document.querySelector('meta[name="theme-color"]');
 const statusBarMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
 if(themeMeta)themeMeta.setAttribute('content',color);
 if(statusBarMeta)statusBarMeta.setAttribute('content',dark?'black':'default');
 document.documentElement.style.backgroundColor = color;
}
function applyTheme(theme){
 const selected = theme === 'dark' ? 'dark' : 'light';
 document.documentElement.dataset.theme = selected;
 syncBrowserChromeTheme(selected);
 const button = $('themeToggle');
 if(button){
  const dark = selected === 'dark';
  button.setAttribute('aria-pressed',String(dark));
  button.setAttribute('aria-label',dark?'ប្ដូរទៅ Light Mode':'ប្ដូរទៅ Dark Mode');
  button.title = dark ? 'ប្ដូរទៅ Light Mode' : 'ប្ដូរទៅ Dark Mode';
  button.innerHTML = '<span class="theme-icon" aria-hidden="true">'+(dark?'<svg class="finance-menu-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"></path></svg>':'<svg class="finance-menu-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5Z"></path></svg>')+'</span><span class="theme-label">'+(dark?'Light Mode':'Dark Mode')+'</span>';
 }
 Object.values(charts).forEach(chart=>{
  if(!chart)return;
  const dark = selected === 'dark';
  const tickColor = dark ? '#c2cede' : '#718096';
  const gridColor = dark ? 'rgba(190,205,225,.14)' : 'rgba(120,140,165,.16)';
  if(chart.options.scales?.x){
   const mobileMonthChart=chart.width<=760&&chart.data.labels?.length===12&&chart.data.labels[0]==='មករា';
   chart.options.scales.x.ticks={...chart.options.scales.x.ticks,color:mobileMonthChart?'rgba(0,0,0,0)':tickColor};
   chart.options.scales.x.grid={...chart.options.scales.x.grid,color:gridColor};
  }
  if(chart.options.scales?.y){chart.options.scales.y.ticks={...chart.options.scales.y.ticks,color:tickColor};chart.options.scales.y.grid={...chart.options.scales.y.grid,color:gridColor};}
  if(chart.options.plugins?.legend)chart.options.plugins.legend.labels={...chart.options.plugins.legend.labels,color:tickColor};
  chart.update('none');
 });
}
let savedTheme = 'light';
try{savedTheme=localStorage.getItem(THEME_STORAGE_KEY)||'light'}catch(error){}
applyTheme(savedTheme);
$('themeToggle').addEventListener('click',()=>{
 const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
 applyTheme(next);
 try{localStorage.setItem(THEME_STORAGE_KEY,next)}catch(error){}
});

const KEY_PLACEHOLDER = 'PASTE_YOUR_SUPABASE_PUBLISHABLE_KEY_HERE';
const configured = SUPABASE_PUBLISHABLE_KEY !== KEY_PLACEHOLDER && SUPABASE_PUBLISHABLE_KEY.length > 20;

// Keep the family account signed in across browser/device restarts.
// Supabase stores the session in localStorage by default; set these options
// explicitly so future client changes do not accidentally disable persistence.
if (configured && window.supabase?.createClient) {
 db = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
   autoRefreshToken: true,
   persistSession: true,
   detectSessionInUrl: true
  }
 });
}
const money = (v) => new Intl.NumberFormat('km-KH',{maximumFractionDigits:0}).format(Number(v)||0)+' ៛';
const setMessage=(id,msg,error=false)=>{const el=$(id);if(!el)return;el.textContent=msg;el.classList.toggle('error',error)};
let toastTimer=null;
function showToast(message,error=false,position='right'){
 let toast=$('appToast');
 if(!toast){toast=document.createElement('div');toast.id='appToast';toast.className='app-toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');document.body.appendChild(toast)}
 toast.textContent=message;
 toast.classList.toggle('error',error);
 toast.classList.toggle('centered',position==='center');
 toast.classList.add('visible');
 if(toastTimer)clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>toast.classList.remove('visible'),3600);
}
const today = new Date(); $('date').value = localDate(today);
// Default the transaction date range to today so mobile date inputs never appear blank.
$('dateFromFilter').value = localDate(today);
$('dateToFilter').value = localDate(today);
populateMonthOptions(localDate(today).slice(0,7));
$('yearFilter').innerHTML = `<option value="${today.getFullYear()}">${reportPeriodKhmerDigits(today.getFullYear())}</option>`;
 $('yearFilter').value = String(today.getFullYear());
if(!configured) $('setupNotice').classList.remove('hidden');
function localDate(d){const x=new Date(d.getTime()-d.getTimezoneOffset()*60000);return x.toISOString().slice(0,10)}
const REMEMBER_EMAIL_KEY='family-finance-login-email';
try{
 const rememberedEmail=localStorage.getItem(REMEMBER_EMAIL_KEY)||'';
 $('email').value=rememberedEmail;
 $('rememberMe').checked=Boolean(rememberedEmail);
}catch(error){}
$('rememberMe').addEventListener('change',()=>{
 if(!$('rememberMe').checked){
  try{localStorage.removeItem(REMEMBER_EMAIL_KEY)}catch(error){}
 }
});
$('togglePassword').addEventListener('click',()=>{
 const passwordInput=$('password');
 const show=passwordInput.type==='password';
 passwordInput.type=show?'text':'password';
 $('togglePassword').setAttribute('aria-pressed',String(show));
 $('togglePassword').setAttribute('aria-label',show?'លាក់ Password':'បង្ហាញ Password');
 $('togglePassword').innerHTML='<span aria-hidden="true">'+(show?'◉':'◎')+'</span>';
});
$('loginForm').addEventListener('submit',async e=>{
 e.preventDefault();
 if(!db)return setMessage('loginMessage','សូមបញ្ចូល Publishable Key ក្នុង app.js ជាមុនសិន។',true);
 const email=$('email').value.trim();
 if($('rememberMe').checked){try{localStorage.setItem(REMEMBER_EMAIL_KEY,email)}catch(error){}}
 else{try{localStorage.removeItem(REMEMBER_EMAIL_KEY)}catch(error){}}
 setMessage('loginMessage','កំពុងពិនិត្យគណនី...');
 const {error}=await db.auth.signInWithPassword({email,password:$('password').value});
 if(error)return setMessage('loginMessage',error.message,true);
 setMessage('loginMessage','បានចូលគណនីដោយជោគជ័យ។');
});
$('forgotPasswordBtn').addEventListener('click',async()=>{
 if(!db)return setMessage('loginMessage','មិនអាចភ្ជាប់ Supabase បានទេ។',true);
 const email=$('email').value.trim();
 if(!email){$('email').focus();return setMessage('loginMessage','សូមបញ្ចូល Email ជាមុនសិន ដើម្បីទទួលតំណកំណត់ Password ថ្មី។',true)}
 const button=$('forgotPasswordBtn');button.disabled=true;setMessage('loginMessage','កំពុងផ្ញើតំណកំណត់ Password ថ្មី...');
 try{
  const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+window.location.pathname});
  if(error)setMessage('loginMessage','មិនអាចផ្ញើអ៊ីមែលបានទេ៖ '+error.message,true);
  else setMessage('loginMessage','បានផ្ញើតំណកំណត់ Password ថ្មីទៅកាន់ Email របស់អ្នក។ សូមពិនិត្យ Inbox ឬ Spam។');
 }catch(error){setMessage('loginMessage','មានបញ្ហាក្នុងការផ្ញើអ៊ីមែល៖ '+error.message,true)}
 finally{button.disabled=false}
});
function showPasswordRecovery(){
 $('loginForm').classList.add('hidden');
 $('passwordRecoveryForm').classList.remove('hidden');
 $('loginHeading').textContent='កំណត់ Password ថ្មី';
 $('loginIntro').textContent='សូមបញ្ចូល Password ថ្មីសម្រាប់គណនីគ្រួសាររបស់អ្នក។';
 $('newPassword').focus();
}
function restoreLoginForm(){
 $('passwordRecoveryForm').classList.add('hidden');
 $('loginForm').classList.remove('hidden');
 $('loginHeading').textContent='ចូលប្រើគណនីគ្រួសារ';
 $('loginIntro').textContent='គ្រប់គ្រងចំណូល និងចំណាយគ្រួសាររបស់អ្នក';
 setMessage('recoveryMessage','');
}
$('cancelPasswordRecovery').addEventListener('click',restoreLoginForm);
$('passwordRecoveryForm').addEventListener('submit',async e=>{
 e.preventDefault();
 if(!$('passwordRecoveryForm').reportValidity())return;
 if($('newPassword').value!==$('confirmNewPassword').value)return setMessage('recoveryMessage','Password ទាំងពីរមិនត្រូវគ្នាទេ។',true);
 setMessage('recoveryMessage','កំពុងធ្វើបច្ចុប្បន្នភាព Password...');
 const {error}=await db.auth.updateUser({password:$('newPassword').value});
 if(error)return setMessage('recoveryMessage','មិនអាចកែប្រែ Password បានទេ៖ '+error.message,true);
 await db.auth.signOut();
 restoreLoginForm();
 $('password').value='';
 setMessage('loginMessage','បានកំណត់ Password ថ្មីដោយជោគជ័យ។ សូមចូលប្រើប្រាស់ម្ដងទៀត។');
});

$('changePasswordBtn').addEventListener('click',()=>{
 if(!db){showToast('មិនអាចភ្ជាប់ Supabase បានទេ។',true);return}
 const isMobilePasswordDialog=window.matchMedia('(max-width: 760px)').matches;
  const modal=openCategoryModal('ប្តូរ Password','<form id="changePasswordForm" class="form-grid"><label class="full">Password បច្ចុប្បន្ន<input id="currentPasswordInput" type="password" autocomplete="current-password" required placeholder="បញ្ចូល Password បច្ចុប្បន្ន"></label><label class="full">Password ថ្មី<input id="nextPasswordInput" type="password" autocomplete="new-password" minlength="8" required placeholder="យ៉ាងតិច 8 តួអក្សរ"></label><label class="full">បញ្ជាក់ Password ថ្មី<input id="confirmPasswordInput" type="password" autocomplete="new-password" minlength="8" required placeholder="បញ្ចូល Password ថ្មីម្តងទៀត"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-password-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">រក្សាទុក Password ថ្មី</button></div><p id="changePasswordMessage" class="message full" role="status" aria-live="polite"></p></form>',{focusDialog:isMobilePasswordDialog});
 const body=modal.querySelector('#transactionModalBody');
 const form=body.querySelector('#changePasswordForm');
 body.querySelector('[data-password-cancel]').addEventListener('click',()=>modal.close());
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!form.reportValidity())return;
  const currentPassword=$('currentPasswordInput').value;
  const nextPassword=$('nextPasswordInput').value;
  const confirmPassword=$('confirmPasswordInput').value;
  if(nextPassword!==confirmPassword){setMessage('changePasswordMessage','Password ថ្មីទាំងពីរមិនត្រូវគ្នាទេ។',true);$('confirmPasswordInput').focus();return}
  if(currentPassword===nextPassword){setMessage('changePasswordMessage','Password ថ្មីត្រូវតែខុសពី Password បច្ចុប្បន្ន។',true);$('nextPasswordInput').focus();return}
  const submit=form.querySelector('button[type="submit"]');
  submit.disabled=true;submit.textContent='កំពុងប្តូរ Password...';
  setMessage('changePasswordMessage','កំពុងផ្ទៀងផ្ទាត់ Password បច្ចុប្បន្ន...');
  try{
   const {error}=await db.auth.updateUser({password:nextPassword,current_password:currentPassword});
   if(error){setMessage('changePasswordMessage','មិនអាចប្តូរ Password បានទេ៖ '+error.message,true);submit.disabled=false;submit.textContent='រក្សាទុក Password ថ្មី';return}
   form.reset();
   setMessage('changePasswordMessage','បានប្តូរ Password ដោយជោគជ័យ។ អ្នកអាចបន្តប្រើប្រាស់គណនីនេះបាន។');
   showToast('បានប្តូរ Password ដោយជោគជ័យ។');
   submit.textContent='បានរក្សាទុក';
   setTimeout(()=>{if(modal.open)modal.close()},1200);
  }catch(error){
   setMessage('changePasswordMessage','មានបញ្ហាក្នុងការប្តូរ Password៖ '+error.message,true);
   submit.disabled=false;submit.textContent='រក្សាទុក Password ថ្មី';
  }
 });
 if(!isMobilePasswordDialog)$('currentPasswordInput').focus({preventScroll:true});
});

$('logoutBtn').addEventListener('click',async()=>{if(db)await db.auth.signOut();showLogin()});
$('repairCurrentDevicePushBtn').addEventListener('click',async()=>{
 const button=$('repairCurrentDevicePushBtn');
 button.disabled=true;
 try{
  await repairCurrentDevicePushSubscription();
 }catch(error){
  setDailyExpenseNotificationStatus(error.message||'មិនអាចជួសជុល Push Subscription បានទេ។',true);
  showToast('មិនអាចជួសជុល Push Subscription បានទេ។',true);
 }finally{button.disabled=false}
});
$('dailyExpenseNotificationEnabled').addEventListener('change',async()=>{
 const input=$('dailyExpenseNotificationEnabled');
 input.disabled=true;
 try{
  if(input.checked)await enableDailyExpensePushNotifications();
  else await disableCurrentDevicePushNotifications();
 }catch(error){
  input.checked=Boolean(dailyExpenseNotificationSettings.enabled&&window.Notification?.permission==='granted');
  setDailyExpenseNotificationStatus(error.message||'មិនអាចកំណត់ការជូនដំណឹងបានទេ។',true);
  showToast('មិនអាចកំណត់ការជូនដំណឹងបានទេ។',true);
 }finally{input.disabled=false}
});

$('monthFilter').addEventListener('change',()=>{transactionPage=1;renderDashboard();syncReportPeriodStepButtons();syncReportPeriodPickerLabels()});$('yearFilter').addEventListener('change',()=>{renderDashboard();syncReportPeriodStepButtons();syncReportPeriodPickerLabels()});
initReportPeriodPickers();$('annualYearFilter').addEventListener('change',()=>{renderDashboard();syncAnnualYearStepButtons()});
document.querySelectorAll('.annual-year-segmented [data-annual-year-step]').forEach(button=>button.addEventListener('click',()=>stepAnnualYear(Number(button.dataset.annualYearStep))));
$('chartMode').addEventListener('change',()=>{ $('dashboardChartMode').value=$('chartMode').value;renderChart('financeChart');renderChart('dashboardFinanceChart') });$('dashboardChartMode').addEventListener('change',()=>{ $('chartMode').value=$('dashboardChartMode').value;renderChart('financeChart');renderChart('dashboardFinanceChart') });populateExportPeriodOptions();$('exportYearFilter').addEventListener('change',handleExportYearChange);$('exportAnnualExcelBtn').addEventListener('click',exportAnnualExcel);$('exportExcelBtn').addEventListener('click',exportMonthlyExcel);$('exportPdfBtn').addEventListener('click',exportMonthlyPdf);$('type').addEventListener('change',renderCategoryOptions);$('addCategoryBtn').addEventListener('click',addCategory);$('categoryRows').addEventListener('click',handleCategoryAction);

// Receipt Scanner: OCR runs in this browser tab; receipt images are not uploaded or saved.
let receiptImageUrl=null,receiptOcrWorker=null;
function setReceiptScannerMessage(message,error=false){const el=$('receiptScannerMessage');if(!el)return;el.textContent=message;el.classList.toggle('error',error)}
function clearReceiptScanner(){
 const camera=$('receiptCameraInput'),gallery=$('receiptGalleryInput'),preview=$('receiptPreview'),wrap=$('receiptPreviewWrap'),progress=$('receiptScanProgress');
 if(camera)camera.value='';if(gallery)gallery.value='';
 if(receiptImageUrl){URL.revokeObjectURL(receiptImageUrl);receiptImageUrl=null}
 if(preview)preview.removeAttribute('src');wrap?.classList.add('hidden');progress?.classList.add('hidden');$('receiptScanProgressBar').value=0;
 setReceiptScannerMessage('រូបភាពនឹងត្រូវបានអាននៅលើឧបករណ៍នេះ។ សូមពិនិត្យព័ត៌មានដែលបានស្គេន មុនរក្សាទុក។');
}
function normalizeReceiptDigits(value){const khmer='០១២៣៤៥៦៧៨៩',latin='0123456789';return String(value||'').replace(/[០-៩]/g,d=>latin[khmer.indexOf(d)])}
function extractReceiptDate(text){
 const normalized=normalizeReceiptDigits(text);let match=normalized.match(/\b(20\d{2})[./-](\d{1,2})[./-](\d{1,2})\b/);
 if(match){const y=Number(match[1]),m=Number(match[2]),d=Number(match[3]),date=new Date(y,m-1,d);if(date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d)return String(y)+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0')}
 match=normalized.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/);
 if(match){let a=Number(match[1]),b=Number(match[2]),y=Number(match[3]),d=a,m=b;if(a<=12&&b>12){m=a;d=b}const date=new Date(y,m-1,d);if(date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d)return String(y)+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0')}
 return '';
}
function extractReceiptAmount(text){
 const normalized=normalizeReceiptDigits(text),lines=normalized.split(/\r?\n/).map(line=>line.trim()).filter(Boolean),totalPattern=/(?:grand\s*total|total\s*due|amount\s*due|net\s*total|total|សរុប|ទឹកប្រាក់សរុប|ត្រូវបង់)/i,hasUsd=/\bUSD\b|\$/.test(normalized);
 for(let i=lines.length-1;i>=0;i--){if(!totalPattern.test(lines[i]))continue;const match=lines[i].match(/(?:៛|KHR\s*)?([0-9][0-9,]*(?:\.\d{1,2})?)(?:\s*(?:៛|KHR|RIEL))?/i);if(match){const amount=Number(match[1].replace(/,/g,''));if(Number.isFinite(amount)&&amount>0&&(!hasUsd||/៛|KHR|RIEL/i.test(lines[i])))return Math.round(amount)}}
 if(hasUsd)return null;
 const candidates=[...normalized.matchAll(/(?:^|[^\d])([0-9][0-9,]{2,})(?:\s*(?:៛|KHR|RIEL))?(?=$|[^\d])/g)].map(match=>Number(match[1].replace(/,/g,''))).filter(value=>Number.isFinite(value)&&value>0&&value<=100000000);
 return candidates.length?Math.round(Math.max(...candidates)):null;
}
function suggestReceiptCategory(text){
 const normalized=String(text||'').toLocaleLowerCase(),match=allCategories.filter(category=>category.transaction_type==='expense').find(category=>normalized.includes(category.name.toLocaleLowerCase()));
 if(match)return match.name;
 const words=['food','restaurant','cafe','market','supermarket','grocery','fuel','gasoline','petrol','electric','water','internet','phone','medicine','pharmacy','សាំង','អាហារ','ផ្សារ','ទឹក','ភ្លើង','ថ្នាំ','ទូរស័ព្ទ'];
 const keyword=words.find(word=>normalized.includes(word));if(keyword){const category=allCategories.find(item=>item.transaction_type==='expense'&&item.name.toLocaleLowerCase().includes(keyword));if(category)return category.name}
 return '';
}
function suggestReceiptDescription(text){
 const lines=String(text||'').split(/\r?\n/).map(line=>line.trim()).filter(line=>line.length>=3&&line.length<=70),skip=/(total|subtotal|tax|vat|change|cash|visa|mastercard|receipt|invoice|date|phone|tel|៛|KHR|USD|សរុប|អាករ)/i;
 const useful=lines.filter(line=>!skip.test(line)&&!/[0-9]{7,}/.test(line));return (useful.slice(0,2).join(' · ')||'វិក្កយបត្រ').slice(0,250);
}
async function scanReceiptFile(file){
 if(!file)return;if(!file.type.startsWith('image/')){setReceiptScannerMessage('សូមជ្រើសរើសឯកសាររូបភាពប៉ុណ្ណោះ។',true);return}
 if(file.size>12*1024*1024){setReceiptScannerMessage('រូបភាពធំពេក។ សូមជ្រើសរើសរូបភាពក្រោម 12 MB។',true);return}
 if(receiptImageUrl)URL.revokeObjectURL(receiptImageUrl);receiptImageUrl=URL.createObjectURL(file);$('receiptPreview').src=receiptImageUrl;$('receiptPreviewWrap').classList.remove('hidden');
 $('receiptScanProgress').classList.remove('hidden');$('receiptScanProgressBar').value=0;$('receiptCameraBtn').disabled=true;$('receiptGalleryBtn').disabled=true;setReceiptScannerMessage('កំពុងរៀបចំ OCR... សូមរង់ចាំ។');
 try{
  if(!window.Tesseract?.createWorker)throw new Error('មិនអាចផ្ទុក OCR Engine បានទេ។ សូមពិនិត្យ Internet ហើយ Refresh កម្មវិធី។');
  receiptOcrWorker=await window.Tesseract.createWorker('eng+khm',1,{logger:message=>{if(message.status)$('receiptScanProgressText').textContent=message.status==='recognizing text'?'កំពុងអានអក្សរ...':'កំពុងរៀបចំ OCR...';if(Number.isFinite(message.progress))$('receiptScanProgressBar').value=message.progress}});
  const result=await receiptOcrWorker.recognize(file),text=String(result?.data?.text||'').trim();if(!text)throw new Error('មិនអាចអានអក្សរពីរូបភាពនេះបានទេ។ សូមថតរូបឱ្យច្បាស់ និងមានពន្លឺល្អ។');
  const amount=extractReceiptAmount(text),date=extractReceiptDate(text),category=suggestReceiptCategory(text);
  $('type').value='expense';renderCategoryOptions();if(amount!==null)$('amount').value=String(amount);if(date)$('date').value=date;if(category)$('category').value=category;$('description').value=suggestReceiptDescription(text);
  $('receiptScanProgressBar').value=1;const found=[amount!==null?'ចំនួនទឹកប្រាក់':'',date?'កាលបរិច្ឆេទ':'',category?'ប្រភេទ':''].filter(Boolean);
  setReceiptScannerMessage(found.length?'បានអានរួច៖ '+found.join(' · ')+'. សូមពិនិត្យ និងកែសម្រួលព័ត៌មាន មុនរក្សាទុក។':'បានអានអក្សររួច ប៉ុន្តែមិនអាចកំណត់ចំនួនទឹកប្រាក់/កាលបរិច្ឆេទបានច្បាស់ទេ។ សូមបំពេញដោយដៃ។');
  openTransactionModal('ពិនិត្យព័ត៌មានវិក្កយបត្រ');
 }catch(error){console.error('Receipt OCR failed:',error);setReceiptScannerMessage(error.message||'មានបញ្ហាក្នុងការអានវិក្កយបត្រ។',true)}
 finally{if(receiptOcrWorker){try{await receiptOcrWorker.terminate()}catch(error){}receiptOcrWorker=null}$('receiptCameraBtn').disabled=false;$('receiptGalleryBtn').disabled=false;$('receiptScanProgress').classList.add('hidden')}
}
$('receiptCameraBtn').addEventListener('click',()=>$('receiptCameraInput').click());
$('receiptGalleryBtn').addEventListener('click',()=>$('receiptGalleryInput').click());
$('receiptCameraInput').addEventListener('change',event=>{const file=event.target.files?.[0];if(file)void scanReceiptFile(file)});
$('receiptGalleryInput').addEventListener('change',event=>{const file=event.target.files?.[0];if(file)void scanReceiptFile(file)});
$('receiptClearBtn').addEventListener('click',clearReceiptScanner);

$('transactionForm').addEventListener('submit',async e=>{e.preventDefault();if(!db)return;setMessage('formMessage','កំពុងរក្សាទុក...');const payload={transaction_type:$('type').value,amount:Number($('amount').value),currency:'KHR',category:$('category').value.trim(),description:$('description').value.trim()||null,transaction_date:$('date').value};const wasEditing=Boolean(editingTransactionId);try{const query=editingTransactionId?db.from('transactions').update(payload).eq('id',editingTransactionId):db.from('transactions').insert(payload);const {error}=await query;if(error){setMessage('formMessage','មិនអាចរក្សាទុកបានទេ៖ '+error.message,true);showToast('មិនអាចរក្សាទុកប្រតិបត្តិការបានទេ។',true);return}resetTransactionForm();closeTransactionModal();const successMessage=wasEditing?'បានកែប្រែប្រតិបត្តិការដោយជោគជ័យ។':'បានរក្សាទុកប្រតិបត្តិការដោយជោគជ័យ។';setMessage('formMessage',successMessage);showToast(successMessage);await loadTransactions()}catch(error){setMessage('formMessage','មានបញ្ហា៖ '+error.message,true);showToast('មានបញ្ហាក្នុងការរក្សាទុកទិន្នន័យ។',true)}});
$('cancelEditBtn').addEventListener('click',()=>{resetTransactionForm();closeTransactionModal()});

function setDailyExpenseNotificationStatus(message,error=false){
 const status=$('dailyExpenseNotificationStatus');
 if(!status)return;
 status.textContent=message;
 status.classList.toggle('error',error);
}
function urlBase64ToUint8Array(value){
 const padding='='.repeat((4-value.length%4)%4);
 const base64=(value+padding).replace(/-/g,'+').replace(/_/g,'/');
 const raw=atob(base64);
 return Uint8Array.from([...raw].map(char=>char.charCodeAt(0)));
}
function isIOSNotificationDevice(){
 return /iPhone|iPad|iPod/i.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
}
function isStandaloneNotificationApp(){
 return navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
}
function requiresIOSHomeScreenNotificationApp(){
 return isIOSNotificationDevice()&&!isStandaloneNotificationApp();
}
async function loadDailyExpenseNotificationSettings(){
 if(!db)return;
 try{
  const {data,error}=await db.from('app_settings').select('setting_value').eq('setting_key',DAILY_EXPENSE_NOTIFICATION_SETTING_KEY).maybeSingle();
  if(error)throw error;
  dailyExpenseNotificationSettings={enabled:false,time:DAILY_EXPENSE_NOTIFICATION_TIME,timezone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE,...(data?.setting_value||{})};
  $('dailyExpenseNotificationEnabled').checked=Boolean(dailyExpenseNotificationSettings.enabled);
  $('dailyExpenseNotificationEnabled').disabled=false;
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){
   setDailyExpenseNotificationStatus('កម្មវិធីរុករកនេះមិនគាំទ្រ Push Notification ទេ។',true);
   return;
  }
  const permission=Notification.permission;
  const registration=await navigator.serviceWorker.ready;
  const subscription=await registration.pushManager.getSubscription();
  const deviceReady=permission==='granted'&&Boolean(subscription);
  if(requiresIOSHomeScreenNotificationApp()){
   $('dailyExpenseNotificationEnabled').checked=false;
   setDailyExpenseNotificationStatus('លើ iPhone/iPad ត្រូវបើក Family Finance ពីរូបតំណាងដែលបាន Add to Home Screen ទើបអាចទទួល Push Notification បាន។',true);
   return;
  }
  $('dailyExpenseNotificationEnabled').checked=Boolean(dailyExpenseNotificationSettings.enabled&&deviceReady);
  // Keep the push endpoint linked to the stable device identity used by the device monitor.
  if(deviceReady){
   const {data:userResult,error:userError}=await db.auth.getUser();
   if(userError||!userResult?.user)throw new Error('សូមចូលគណនីម្តងទៀត មុនពេលធ្វើបច្ចុប្បន្នភាព Push Subscription។');
   await registerCurrentSecurityDevice();
   const payload={user_id:userResult.user.id,device_id:getSecurityDeviceId(),endpoint:subscription.endpoint,subscription:subscription.toJSON(),updated_at:new Date().toISOString()};
   const {error:subscriptionError}=await db.from('push_subscriptions').upsert(payload,{onConflict:'endpoint'});
   if(subscriptionError)throw subscriptionError;
  }
  if(DAILY_EXPENSE_VAPID_PUBLIC_KEY==='ADD_VAPID_PUBLIC_KEY_HERE'){
   setDailyExpenseNotificationStatus('មុខងារនេះត្រូវការកំណត់ Push Key មុនពេលប្រើ។');
   return;
  }else if(permission==='denied'){
   setDailyExpenseNotificationStatus('ការអនុញ្ញាត Notification ត្រូវបានបិទក្នុង Browser Settings។',true);
  }else if(dailyExpenseNotificationSettings.enabled&&deviceReady){
   setDailyExpenseNotificationStatus('ឧបករណ៍នេះបានចុះឈ្មោះទទួល Notification រួចរាល់ · ម៉ោង 7:00 យប់');
  }else if(dailyExpenseNotificationSettings.enabled){
   setDailyExpenseNotificationStatus('ប្រព័ន្ធបានបើកហើយ ប៉ុន្តែឧបករណ៍នេះមិនទាន់ចុះឈ្មោះទេ។ សូមបើកការជូនដំណឹងលើឧបករណ៍នេះ។');
  }else{
   setDailyExpenseNotificationStatus('មិនទាន់បើកការជូនដំណឹងលើឧបករណ៍នេះទេ · ម៉ោង 7:00 យប់');
  }
 }catch(error){
  console.warn('Daily expense notification settings could not be loaded:',error);
  setDailyExpenseNotificationStatus('មិនអាចផ្ទុកការកំណត់ Notification បានទេ។ សូមពិនិត្យការរៀបចំ Supabase។',true);
 }
}
const NOTIFICATION_HISTORY_MONTHS=[
 ['01','មករា'],['02','កុម្ភៈ'],['03','មីនា'],['04','មេសា'],
 ['05','ឧសភា'],['06','មិថុនា'],['07','កក្កដា'],['08','សីហា'],
 ['09','កញ្ញា'],['10','តុលា'],['11','វិច្ឆិកា'],['12','ធ្នូ']
];
let notificationHistoryFiltersInitialized=false;
const notificationHistoryPages={expense:1,income:1,balance:1,carLoan:1,familyLoan:1,loanSuccess:1};
const notificationHistoryRowsByType={expense:[],income:[],balance:[],carLoan:[],familyLoan:[],loanSuccess:[]};
function getCambodiaYearMonth(){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE,year:'numeric',month:'2-digit'}).formatToParts(new Date());
 return {year:parts.find(part=>part.type==='year')?.value||String(new Date().getFullYear()),month:parts.find(part=>part.type==='month')?.value||'01'};
}
function formatRecentActivityTime(value){
 if(!value)return '';
 const timestamp=new Date(value);
 if(Number.isNaN(timestamp.getTime()))return '';
 return new Intl.DateTimeFormat('en-US',{timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE,hour:'2-digit',minute:'2-digit',hour12:true}).format(timestamp);
}
function formatNotificationHistoryDate(value,{includeTime=false}={}){
 if(includeTime)return new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE}).format(new Date(value));
 return new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE}).format(new Date(String(value)+'T12:00:00+07:00'));
}
function formatNotificationHistoryDateTime(row){
 const date=formatNotificationHistoryDate(row.notification_date);
 const time=formatRecentActivityTime(row.created_at);
 return '<span class="transaction-date-time">'+escapeHtml(date)+(time?'<span class="muted transaction-time">'+escapeHtml(time)+'</span>':'')+'</span>';
}
function renderNotificationHistoryTable(type){
 const rows=notificationHistoryRowsByType[type]||[];
 const config={
  expense:{body:'expenseNotificationHistoryRows',pagination:'expenseNotificationHistoryPagination',summary:'expenseNotificationHistorySummary',columns:6},
  income:{body:'incomeNotificationHistoryRows',pagination:'incomeNotificationHistoryPagination',summary:'incomeNotificationHistorySummary',columns:6},
  balance:{body:'balanceNotificationHistoryRows',pagination:'balanceNotificationHistoryPagination',summary:'balanceNotificationHistorySummary',columns:5},
  carLoan:{body:'carLoanPaymentReminderHistoryRows',pagination:'carLoanPaymentReminderHistoryPagination',summary:'carLoanPaymentReminderHistorySummary',columns:6},
  familyLoan:{body:'familyLoanPaymentReminderHistoryRows',pagination:'familyLoanPaymentReminderHistoryPagination',summary:'familyLoanPaymentReminderHistorySummary',columns:7},
  loanSuccess:{body:'loanPaymentSuccessHistoryRows',pagination:'loanPaymentSuccessHistoryPagination',summary:'loanPaymentSuccessHistorySummary',columns:8}
 }[type];
 if(!config)return;
 const body=$(config.body),pagination=$(config.pagination),summary=$(config.summary);
 if(!body||!pagination||!summary)return;
 const perPage=getResponsivePaginationPageSize(),pageCount=Math.max(1,Math.ceil(rows.length/perPage));
 notificationHistoryPages[type]=Math.min(Math.max(1,notificationHistoryPages[type]||1),pageCount);
 const page=notificationHistoryPages[type],startIndex=(page-1)*perPage;
 const visibleRows=rows.slice(startIndex,startIndex+perPage);
 const statusNames={sent:'ជោគជ័យ',partial:'ជោគជ័យមួយចំនួន',failed:'បរាជ័យ',no_devices:'គ្មានឧបករណ៍',no_notification:'មិនមានការជូនដំណឹង'};
 body.innerHTML=rows.length?visibleRows.map((row,index)=>{
  const number=startIndex+index+1;
  const statusLabel=statusNames[row.status]||row.status||'—';
  const statusClass=row.status==='sent'?'sent':row.status==='partial'?'partial':row.status==='no_notification'?'no-notification':'failed';
  const status='<span class="notification-status notification-status--'+statusClass+'">'+escapeHtml(statusLabel)+'</span>';
  const sentDevices=row.status==='no_notification'?'—':escapeHtml(String(row.sent_count??0)+'/'+String(row.device_count??0));
  if(type==='expense'){const hasExpenses=Number(row.expense_count||0)>0;return '<tr><td data-label="លេខរៀង">'+number+'</td><td data-label="កាលបរិច្ឆេទ">'+formatNotificationHistoryDateTime(row)+'</td><td data-label="ទឹកប្រាក់ចំណាយ">'+(row.status==='no_notification'&&!hasExpenses?'—':escapeHtml(money(row.expense_total||0)))+'</td><td data-label="ចំនួនប្រតិបត្តិការ">'+(row.status==='no_notification'&&!hasExpenses?'—':escapeHtml(String(row.expense_count||0)))+'</td><td data-label="លទ្ធផល">'+status+'</td><td data-label="ផ្ញើបាន / ឧបករណ៍">'+sentDevices+'</td></tr>'}
  if(type==='balance')return '<tr><td data-label="លេខរៀង">'+number+'</td><td data-label="កាលបរិច្ឆេទ និងម៉ោង">'+formatNotificationHistoryDateTime(row)+'</td><td data-label="ទឹកប្រាក់នៅសល់">'+escapeHtml(money(row.balance_total||0))+'</td><td data-label="លទ្ធផល">'+status+'</td><td data-label="ផ្ញើបាន / ឧបករណ៍">'+sentDevices+'</td></tr>';
  if(type==='carLoan'){
   const sentAt=row.created_at?new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE}).format(new Date(row.created_at)):'—';
   const paymentDate=debtUsdDateLabel(row.payment_date);
   const amount=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(row.amount_due)||0);
   return '<tr><td data-label="លេខរៀង">'+number+'</td><td data-label="កាលបរិច្ឆេទ និងម៉ោងផ្ញើ">'+escapeHtml(sentAt)+'</td><td data-label="ថ្ងៃត្រូវបង់">'+escapeHtml(paymentDate)+'</td><td data-label="ប្រាក់ត្រូវបង់">'+escapeHtml(amount)+'</td><td data-label="លទ្ធផល">'+status+'</td><td data-label="ផ្ញើបាន / ឧបករណ៍">'+sentDevices+'</td></tr>';
  }
  if(type==='familyLoan'){
   const sentAt=row.created_at?new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE}).format(new Date(row.created_at)):'—';
   const loanAmount=money(row.loan_principal||0),amount=money(row.amount_due||0);
   const paymentDate=formatNotificationHistoryDate(row.payment_date);
   return '<tr><td data-label="លេខរៀង">'+number+'</td><td data-label="កាលបរិច្ឆេទ និងម៉ោងផ្ញើ">'+escapeHtml(sentAt)+'</td><td data-label="ចំនួនកម្ចី">'+escapeHtml(loanAmount)+'</td><td data-label="ថ្ងៃត្រូវបង់">'+escapeHtml(paymentDate)+'</td><td data-label="ប្រាក់ត្រូវបង់">'+escapeHtml(amount)+'</td><td data-label="លទ្ធផល">'+status+'</td><td data-label="ផ្ញើបាន / ឧបករណ៍">'+sentDevices+'</td></tr>';
  }
  if(type==='loanSuccess'){
   const sentAt=row.created_at?new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE}).format(new Date(row.created_at)):'—';
   const paymentDate=formatNotificationHistoryDate(row.payment_date);
   const isCar=row.loan_type==='car';
   const amount=isCar?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(row.amount_due)||0):money(row.amount_due||0);
   const loanType=isCar?'CAR LOAN':'FAMILY LOAN';
   const deliveryNames={sent:'បានផ្ញើ',partial:'បានផ្ញើមួយចំនួន',failed:'បរាជ័យ',no_devices:'គ្មានឧបករណ៍'};
   const deliveryStatus=Number(row.device_count||0)<=0?'no_devices':Number(row.sent_count||0)>=Number(row.device_count||0)?'sent':Number(row.sent_count||0)>0?'partial':'failed';
   const delivery='<span class="notification-status notification-status--'+(deliveryStatus==='sent'?'sent':deliveryStatus==='partial'?'partial':deliveryStatus==='no_devices'?'failed':'failed')+'">'+escapeHtml(deliveryNames[deliveryStatus]||deliveryStatus)+'</span>';
   return '<tr><td data-label="លេខរៀង">'+number+'</td><td data-label="កាលបរិច្ឆេទ និងម៉ោង">'+escapeHtml(sentAt)+'</td><td data-label="ប្រភេទកម្ចី">'+loanType+'</td><td data-label="កាលបរិច្ឆេទបង់ប្រាក់">'+escapeHtml(paymentDate)+'</td><td data-label="ទឹកប្រាក់ត្រូវបង់">'+escapeHtml(amount)+'</td><td data-label="ស្ថានភាព">ជោគជ័យ</td><td data-label="លទ្ធផលផ្ញើ">'+delivery+'</td><td data-label="ផ្ញើបាន / ឧបករណ៍">'+sentDevices+'</td></tr>';
  }
  return '<tr><td data-label="លេខរៀង">'+number+'</td><td data-label="កាលបរិច្ឆេទ">'+formatNotificationHistoryDateTime(row)+'</td><td data-label="ទឹកប្រាក់ចំណូល">'+escapeHtml(money(row.income_total||0))+'</td><td data-label="ចំនួនប្រតិបត្តិការ">'+escapeHtml(String(row.income_count||0))+'</td><td data-label="លទ្ធផល">'+status+'</td><td data-label="ផ្ញើបាន / ឧបករណ៍">'+sentDevices+'</td></tr>';
 }).join(''):'<tr><td colspan="'+config.columns+'" class="muted">មិនទាន់មានប្រវត្តិការជូនដំណឹងទេ។</td></tr>';
 if(rows.length>perPage){
  const buttons=Array.from({length:pageCount},(_,index)=>{const value=index+1;return '<button type="button" class="pagination-page'+(value===page?' active':'')+'" data-notification-type-page="'+value+'" aria-label="ទំព័រ '+value+'" '+(value===page?'aria-current="page"':'')+'>'+value+'</button>'}).join('');
  pagination.innerHTML='<span class="pagination-info">បង្ហាញ '+(startIndex+1)+'–'+Math.min(startIndex+perPage,rows.length)+' ក្នុង '+rows.length+' កំណត់ត្រា</span><div class="pagination-controls"><button type="button" class="pagination-nav" data-notification-type-page="'+(page-1)+'" '+(page===1?'disabled':'')+'>មុន</button>'+buttons+'<button type="button" class="pagination-nav" data-notification-type-page="'+(page+1)+'" '+(page===pageCount?'disabled':'')+'>បន្ទាប់</button></div>';
  pagination.querySelectorAll('[data-notification-type-page]').forEach(button=>button.addEventListener('click',()=>{
   const nextPage=Number(button.getAttribute('data-notification-type-page'));
   if(!Number.isInteger(nextPage)||nextPage<1||nextPage>pageCount||nextPage===notificationHistoryPages[type])return;
   notificationHistoryPages[type]=nextPage;renderNotificationHistoryTable(type);
  }));
 }else pagination.innerHTML='';
 summary.textContent='សរុប '+rows.length+' កំណត់ត្រា';
}
async function loadNotificationHistory({initializeFilters=false}={}){
 const monthSelect=$('notificationHistoryMonthFilter'),yearSelect=$('notificationHistoryYearFilter');
 if(!monthSelect||!yearSelect)return;
 if(initializeFilters&&!notificationHistoryFiltersInitialized){
  const {data:dateRows,error:dateError}=await db.from('notification_delivery_history').select('notification_date').order('notification_date',{ascending:false}).limit(1000);
  if(dateError)throw dateError;
  const {data:carLoanDateRows,error:carLoanDateError}=await db.from('car_loan_payment_reminder_history').select('reminder_date').order('reminder_date',{ascending:false}).limit(1000);
  if(carLoanDateError)throw carLoanDateError;
  const {data:familyLoanDateRows,error:familyLoanDateError}=await db.from('family_loan_payment_reminder_history').select('reminder_date').order('reminder_date',{ascending:false}).limit(1000);
  if(familyLoanDateError)throw familyLoanDateError;
  const {data:loanSuccessDateRows,error:loanSuccessDateError}=await db.from('loan_payment_success_notification_history').select('created_at').order('created_at',{ascending:false}).limit(1000);
  if(loanSuccessDateError)throw loanSuccessDateError;
  const availableDates=[...(dateRows||[]).map(row=>String(row.notification_date||'')),...(carLoanDateRows||[]).map(row=>String(row.reminder_date||'')),...(familyLoanDateRows||[]).map(row=>String(row.reminder_date||'')),...(loanSuccessDateRows||[]).map(row=>{const d=new Date(row.created_at);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('en-CA',{timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(d)})].filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value));
  const years=[...new Set(availableDates.map(value=>value.slice(0,4)))].sort((a,b)=>b.localeCompare(a)),current=getCambodiaYearMonth(),latestDate=availableDates[0]||'';
  const defaultYear=years.includes(current.year)?current.year:(latestDate.slice(0,4)||current.year);
  const defaultMonth=availableDates.some(value=>value.startsWith(defaultYear+'-'+current.month))?current.month:(latestDate.startsWith(defaultYear+'-')?latestDate.slice(5,7):current.month);
  yearSelect.innerHTML=(years.includes(current.year)?years:[current.year,...years]).map(year=>'<option value="'+year+'">'+year+'</option>').join('');
  monthSelect.innerHTML=NOTIFICATION_HISTORY_MONTHS.map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('');
  yearSelect.value=defaultYear;monthSelect.value=defaultMonth;
  if(!notificationHistoryFiltersInitialized){
   const reload=()=>{Object.keys(notificationHistoryPages).forEach(type=>notificationHistoryPages[type]=1);loadNotificationHistory().catch(handleNotificationHistoryError)};
   monthSelect.addEventListener('change',reload);yearSelect.addEventListener('change',reload);notificationHistoryFiltersInitialized=true;
  }
 }
 const year=yearSelect.value,month=monthSelect.value;
 if(!/^\d{4}$/.test(year)||!/^\d{2}$/.test(month))return;
 const startDate=year+'-'+month+'-01',nextMonth=new Date(Date.UTC(Number(year),Number(month),1)).toISOString().slice(0,10);
 const {data,error}=await db.from('notification_delivery_history').select('id,notification_type,notification_date,status,device_count,sent_count,failed_count,expense_total,expense_count,income_total,income_count,balance_total,created_at').gte('notification_date',startDate).lt('notification_date',nextMonth).order('notification_date',{ascending:false}).order('created_at',{ascending:false}).limit(1000);
 if(error)throw error;
 const allRows=data||[];
 const {data:carLoanRows,error:carLoanHistoryError}=await db.from('car_loan_payment_reminder_history')
  .select('id,loan_id,installment_id,installment_number,reminder_date,payment_date,amount_due,status,device_count,sent_count,failed_count,created_at')
  .gte('reminder_date',startDate).lt('reminder_date',nextMonth)
  .order('reminder_date',{ascending:false}).order('created_at',{ascending:false}).limit(1000);
 if(carLoanHistoryError)throw carLoanHistoryError;
 const {data:familyLoanRows,error:familyLoanHistoryError}=await db.from('family_loan_payment_reminder_history')
  .select('id,loan_id,installment_id,installment_number,loan_principal,reminder_date,payment_date,amount_due,status,device_count,sent_count,failed_count,created_at')
  .gte('reminder_date',startDate).lt('reminder_date',nextMonth)
  .order('reminder_date',{ascending:false}).order('created_at',{ascending:false}).order('loan_principal',{ascending:false}).limit(1000);
 if(familyLoanHistoryError)throw familyLoanHistoryError;
 const startTimestamp=startDate+'T00:00:00+07:00',nextTimestamp=nextMonth+'T00:00:00+07:00';
 const {data:loanSuccessRows,error:loanSuccessError}=await db.from('loan_payment_success_notification_history')
  .select('id,loan_type,loan_id,installment_id,installment_number,payment_date,amount_due,payment_status,delivery_status,device_count,sent_count,failed_count,error_message,created_at')
  .gte('created_at',startTimestamp).lt('created_at',nextTimestamp)
  .order('created_at',{ascending:false}).limit(1000);
 if(loanSuccessError)throw loanSuccessError;
 const expenseRows=allRows.filter(row=>row.notification_type==='expense');
 const expenseByDate=new Map();expenseRows.forEach(row=>{if(!expenseByDate.has(row.notification_date))expenseByDate.set(row.notification_date,row)});
 // Use actual transaction data for each calendar day, independently of whether a push was delivered.
 const monthlyExpenseTransactions=[];
 const monthlyBalanceTransactions=[];
 const transactionPageSize=500;
 for(let offset=0;;offset+=transactionPageSize){
  const {data:transactionRows,error:transactionError}=await db.from('transactions')
   .select('transaction_date,transaction_type,amount')
   .in('transaction_type',['income','expense'])
   .gte('transaction_date',startDate)
   .lt('transaction_date',nextMonth)
   .order('transaction_date',{ascending:false})
   .range(offset,offset+transactionPageSize-1);
  if(transactionError)throw transactionError;
  monthlyBalanceTransactions.push(...(transactionRows||[]));
  monthlyExpenseTransactions.push(...(transactionRows||[]).filter(row=>row.transaction_type==='expense'));
  if(!transactionRows||transactionRows.length<transactionPageSize)break;
 }
 const expenseTotalsByDate=new Map();
 monthlyExpenseTransactions.forEach(transaction=>{
  const date=transaction.transaction_date;
  if(!date)return;
  const totals=expenseTotalsByDate.get(date)||{expense_total:0,expense_count:0};
  totals.expense_total+=Number(transaction.amount)||0;
  totals.expense_count+=1;
  expenseTotalsByDate.set(date,totals);
 });
 const balanceByDate=new Map();
 monthlyBalanceTransactions.forEach(transaction=>{
  const date=transaction.transaction_date;
  if(!date)return;
  const totals=balanceByDate.get(date)||{income:0,expense:0};
  totals[transaction.transaction_type]+=Number(transaction.amount)||0;
  balanceByDate.set(date,totals);
 });
 const now=new Date();
 const currentParts=new Intl.DateTimeFormat('en-CA',{timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const currentValues=Object.fromEntries(currentParts.map(part=>[part.type,part.value]));
 const todayKey=currentValues.year+'-'+currentValues.month+'-'+currentValues.day;
 const notificationTimeReached=Number(currentValues.hour)>=19;
 const balanceNotificationTimeReached=Number(currentValues.hour)>19||(Number(currentValues.hour)===19&&Number(currentValues.minute)>=10);
 const lastDay=new Date(Date.UTC(Number(year),Number(month),0)).getUTCDate();
 const isCurrentMonth=year+'-'+month===todayKey.slice(0,7);
 const lastDayToShow=startDate>todayKey?0:(isCurrentMonth?Number(todayKey.slice(8,10))-(notificationTimeReached?0:1):lastDay);
 const balanceLastDayToShow=startDate>todayKey?0:(isCurrentMonth?Number(todayKey.slice(8,10))-(balanceNotificationTimeReached?0:1):lastDay);
 notificationHistoryRowsByType.expense=[];
 for(let day=lastDayToShow;day>=1;day--){const dateKey=year+'-'+month+'-'+String(day).padStart(2,'0');const delivery=expenseByDate.get(dateKey)||{};const actualTotals=expenseTotalsByDate.get(dateKey)||{expense_total:0,expense_count:0};notificationHistoryRowsByType.expense.push({...delivery,id:delivery.id||'no-expense-notification-'+dateKey,notification_date:dateKey,status:delivery.status||'no_notification',device_count:delivery.device_count||0,sent_count:delivery.sent_count||0,failed_count:delivery.failed_count||0,...actualTotals})}
 notificationHistoryRowsByType.income=allRows.filter(row=>row.notification_type==='income');
 const balanceByDateHistory=new Map();allRows.filter(row=>row.notification_type==='balance').forEach(row=>{if(!balanceByDateHistory.has(row.notification_date))balanceByDateHistory.set(row.notification_date,row)});
 notificationHistoryRowsByType.balance=[];
 notificationHistoryRowsByType.carLoan=carLoanRows||[];
 notificationHistoryRowsByType.familyLoan=familyLoanRows||[];
 notificationHistoryRowsByType.loanSuccess=loanSuccessRows||[];
 let runningBalance=0;
 const dailyBalanceChanges=new Map();balanceByDate.forEach((totals,date)=>dailyBalanceChanges.set(date,totals.income-totals.expense));
 for(let day=1;day<=balanceLastDayToShow;day++){
  const dateKey=year+'-'+month+'-'+String(day).padStart(2,'0');
  runningBalance+=dailyBalanceChanges.get(dateKey)||0;
  const delivery=balanceByDateHistory.get(dateKey)||{};
  notificationHistoryRowsByType.balance.unshift({...delivery,id:delivery.id||'no-balance-notification-'+dateKey,notification_date:dateKey,status:delivery.status||'no_notification',device_count:delivery.device_count||0,sent_count:delivery.sent_count||0,failed_count:delivery.failed_count||0,balance_total:delivery.balance_total===undefined?runningBalance:delivery.balance_total});
 }
 ['expense','income','balance','carLoan','familyLoan','loanSuccess'].forEach(renderNotificationHistoryTable);
}
function handleNotificationHistoryError(error){
 console.warn('Notification history could not be loaded:',error);
 [['expenseNotificationHistoryRows',6],['incomeNotificationHistoryRows',6],['balanceNotificationHistoryRows',5],['carLoanPaymentReminderHistoryRows',6],['familyLoanPaymentReminderHistoryRows',7],['loanPaymentSuccessHistoryRows',8]].forEach(([id,columns])=>{const body=$(id);if(body)body.innerHTML='<tr><td colspan="'+columns+'" class="muted">មិនអាចផ្ទុកប្រវត្តិបានទេ។ សូមពិនិត្យការតភ្ជាប់។</td></tr>'});
 ['expenseNotificationHistoryPagination','incomeNotificationHistoryPagination','balanceNotificationHistoryPagination','carLoanPaymentReminderHistoryPagination','familyLoanPaymentReminderHistoryPagination','loanPaymentSuccessHistoryPagination'].forEach(id=>{if($(id))$(id).innerHTML=''});
 ['expenseNotificationHistorySummary','incomeNotificationHistorySummary','balanceNotificationHistorySummary','carLoanPaymentReminderHistorySummary','familyLoanPaymentReminderHistorySummary','loanPaymentSuccessHistorySummary'].forEach(id=>{if($(id))$(id).textContent='មានបញ្ហាក្នុងការផ្ទុកទិន្នន័យ'});
}
async function loadNotificationDashboard(){
 if(!db||!$('notificationPermissionValue'))return;
 const permission=window.Notification?Notification.permission:'unsupported';
 const permissionLabels={granted:'បានអនុញ្ញាត',denied:'បានបិទក្នុង Browser',default:'មិនទាន់ស្នើសុំ',unsupported:'មិនគាំទ្រ'};
 $('notificationPermissionValue').textContent=permissionLabels[permission]||permission;
 try{
  const {data:deviceRows,error}=await db.from('push_subscriptions').select('device_id').not('device_id','is',null);
  if(error)throw error;
  const deviceCount=new Set((deviceRows||[]).map(row=>row.device_id).filter(Boolean)).size;
  $('notificationDeviceCount').textContent=String(deviceCount)+' ឧបករណ៍';
  const {data:latestRows,error:latestError}=await db.from('notification_delivery_history')
   .select('created_at').order('created_at',{ascending:false}).limit(1);
  if(latestError)throw latestError;
  $('notificationLastSent').textContent=latestRows?.length
   ?new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE}).format(new Date(latestRows[0].created_at))
   :'មិនទាន់មានប្រវត្តិផ្ញើ';
  await loadNotificationHistory({initializeFilters:true});
 }catch(error){
  console.warn('Notification dashboard could not be loaded:',error);
  $('notificationDeviceCount').textContent='មិនអាចផ្ទុកបាន';
  $('notificationLastSent').textContent='មិនអាចផ្ទុកបាន';
  handleNotificationHistoryError(error);
 }
}
async function getDailyExpenseVapidKeyFingerprint(){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(DAILY_EXPENSE_VAPID_PUBLIC_KEY));
 return Array.from(new Uint8Array(digest)).slice(0,8).map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
$('testDailyExpenseNotificationBtn')?.addEventListener('click',async()=>{
 const button=$('testDailyExpenseNotificationBtn');if(button)button.disabled=true;
 try{
  setDailyExpenseNotificationStatus('កំពុងពិនិត្យ Push Subscription និងផ្ញើ Test Notification...');
  const registration=await navigator.serviceWorker.ready;
  const currentSubscription=await registration.pushManager.getSubscription();
  const vapidPublicKeyFingerprint=await getDailyExpenseVapidKeyFingerprint();
  const {data,error}=await db.functions.invoke('send-test-notification',{body:{currentEndpoint:currentSubscription?.endpoint||null,vapidPublicKeyFingerprint}});
  if(error)throw error;
  const sent=Number(data?.sent||0),total=Number(data?.totalDevices||0),currentDevice=data?.currentDevice||{status:'not_registered'};
  if(currentDevice.status==='expired'){
   await currentSubscription?.unsubscribe();
   $('dailyExpenseNotificationEnabled').checked=false;
   setDailyExpenseNotificationStatus('Push Subscription របស់ឧបករណ៍នេះផុតសុពលភាពហើយ (HTTP '+(currentDevice.statusCode||'404/410')+')។ សូមបិទ/បើក Notification ម្តងទៀត ដើម្បីចុះឈ្មោះថ្មី។',true);
  }else if(currentDevice.status==='failed'){
   const code=currentDevice.statusCode?' · HTTP '+currentDevice.statusCode:'';
   const pushHost=currentDevice.pushServiceHost?' · '+currentDevice.pushServiceHost:'';
   const detail=String(currentDevice.responseBody||currentDevice.error||'មិនមានព័ត៌មានលម្អិតពី Push Service។').slice(0,240);
   const keyDiagnostic=data?.vapidKeyDiagnostic;
   const keyStatus=keyDiagnostic?.match===true?' · VAPID Key: MATCH ('+keyDiagnostic.clientFingerprint+')':keyDiagnostic?.match===false?' · VAPID KEY MISMATCH · Client: '+keyDiagnostic.clientFingerprint+' / Server: '+keyDiagnostic.serverFingerprint:keyDiagnostic?.match===null?' · VAPID Key: មិនអាចប្រៀបធៀបបាន':'';
   setDailyExpenseNotificationStatus('ឧបករណ៍នេះបរាជ័យក្នុងការផ្ញើ Push'+code+pushHost+keyStatus+'។ Detail: '+detail+'។ ឧបករណ៍ផ្សេងទៀត៖ '+sent+'/'+total+' ជោគជ័យ។',true);
  }else if(currentDevice.status==='sent'){
   setDailyExpenseNotificationStatus('Server បានទទួលស្គាល់ Push សម្រាប់ឧបករណ៍នេះ។ សរុប '+sent+'/'+total+' ឧបករណ៍ជោគជ័យ។');
  }else if(data?.status==='no_devices'){
   setDailyExpenseNotificationStatus('មិនមានឧបករណ៍ដែលបានចុះឈ្មោះទទួល Push Notification ទេ។',true);
  }else{
   setDailyExpenseNotificationStatus('ឧបករណ៍នេះមិនមាន Push Subscription នៅក្នុង Server ទេ។ សូមបើក Notification លើឧបករណ៍នេះម្ដងទៀត។',true);
  }
  await loadNotificationHistory();
  const {data:latestRows,error:latestError}=await db.from('notification_delivery_history').select('created_at').order('created_at',{ascending:false}).limit(1);
  if(!latestError&&latestRows?.length)$('notificationLastSent').textContent=new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE}).format(new Date(latestRows[0].created_at));
 }catch(error){
  console.warn('Test push notification could not be sent:',error);
  setDailyExpenseNotificationStatus('មិនអាចផ្ញើ Test Notification បានទេ។ សូមពិនិត្យការតភ្ជាប់ និងសិទ្ធិគណនី។',true);
 }finally{if(button)button.disabled=false;}
});
async function persistDailyExpenseNotificationSettings(enabled){
 const next={enabled:Boolean(enabled),time:DAILY_EXPENSE_NOTIFICATION_TIME,timezone:DAILY_EXPENSE_NOTIFICATION_TIMEZONE};
 const {error}=await db.from('app_settings').upsert({setting_key:DAILY_EXPENSE_NOTIFICATION_SETTING_KEY,setting_value:next},{onConflict:'setting_key'});
 if(error)throw error;
 dailyExpenseNotificationSettings=next;
 $('dailyExpenseNotificationEnabled').checked=next.enabled;
}
async function saveDailyExpenseNotificationSettings(enabled){
 await persistDailyExpenseNotificationSettings(enabled);
 setDailyExpenseNotificationStatus(enabled?'បានបិទ/បើកការជូនដំណឹងតាមការកំណត់រួចរាល់។':'បានបិទការជូនដំណឹងប្រចាំថ្ងៃ។');
 showToast(enabled?'បានរក្សាទុកការកំណត់ Notification។':'បានបិទការជូនដំណឹងប្រចាំថ្ងៃ។');
}
async function disableCurrentDevicePushNotifications(){
 const registration=await navigator.serviceWorker.ready;
 const subscription=await registration.pushManager.getSubscription();
 if(subscription){
  const {error}=await db.from('push_subscriptions').delete().eq('endpoint',subscription.endpoint);
  if(error)throw new Error('មិនអាចដកឧបករណ៍នេះចេញពី Push Subscription បានទេ៖ '+error.message);
  await subscription.unsubscribe();
 }
 $('dailyExpenseNotificationEnabled').checked=false;
 setDailyExpenseNotificationStatus('បានបិទ Notification លើឧបករណ៍នេះប៉ុណ្ណោះ។ ឧបករណ៍ផ្សេងទៀតនៅតែទទួលបានដដែល។');
 showToast('បានបិទ Notification លើឧបករណ៍នេះ។');
}
async function enableDailyExpensePushNotifications(){
 if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw new Error('Browser នេះមិនគាំទ្រ Push Notification ទេ។');
 if(requiresIOSHomeScreenNotificationApp())throw new Error('លើ iPhone/iPad សូមចុច Share → Add to Home Screen ហើយបើក Family Finance ពីរូបតំណាងថ្មី ដើម្បីបើក Notification។');
 if(DAILY_EXPENSE_VAPID_PUBLIC_KEY==='ADD_VAPID_PUBLIC_KEY_HERE')throw new Error('មិនទាន់បានកំណត់ VAPID Public Key សម្រាប់ Push Notification ទេ។');
 let permission=Notification.permission;
 if(permission!=='granted')permission=await Notification.requestPermission();
 if(permission!=='granted')throw new Error('សូមអនុញ្ញាត Notification ក្នុង Browser ដើម្បីទទួលការរំលឹក។');
 const registration=await navigator.serviceWorker.ready;
 let subscription=await registration.pushManager.getSubscription();
 if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(DAILY_EXPENSE_VAPID_PUBLIC_KEY)});
 const {data:userResult,error:userError}=await db.auth.getUser();
 if(userError||!userResult?.user)throw new Error('សូមចូលគណនីម្តងទៀត មុនពេលបើក Notification។');
 await registerCurrentSecurityDevice();
 const payload={user_id:userResult.user.id,device_id:getSecurityDeviceId(),endpoint:subscription.endpoint,subscription:subscription.toJSON(),updated_at:new Date().toISOString()};
 const {error:subscriptionError}=await db.from('push_subscriptions').upsert(payload,{onConflict:'endpoint'});
 if(subscriptionError)throw new Error('មិនអាចរក្សាទុក Push Subscription បានទេ៖ '+subscriptionError.message);
 await persistDailyExpenseNotificationSettings(true);
 setDailyExpenseNotificationStatus('បានបើក Push Notification រួចរាល់ · រៀងរាល់ម៉ោង 7:00 យប់');
 showToast('បានបើកការជូនដំណឹងប្រចាំថ្ងៃរួចរាល់។');
}

async function repairCurrentDevicePushSubscription(){
 if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw new Error('Browser នេះមិនគាំទ្រ Push Notification ទេ។');
 if(requiresIOSHomeScreenNotificationApp())throw new Error('លើ iPhone/iPad សូមចុច Share → Add to Home Screen ហើយបើក Family Finance ពីរូបតំណាងថ្មី មុនពេលជួសជុល Notification។');
 if(DAILY_EXPENSE_VAPID_PUBLIC_KEY==='ADD_VAPID_PUBLIC_KEY_HERE')throw new Error('មិនទាន់បានកំណត់ VAPID Public Key សម្រាប់ Push Notification ទេ។');
 if(Notification.permission!=='granted')throw new Error('សូមអនុញ្ញាត Notification ក្នុង Browser Settings ជាមុនសិន។');
 const {data:userResult,error:userError}=await db.auth.getUser();
 if(userError||!userResult?.user)throw new Error('សូមចូលគណនីម្តងទៀត មុនពេលជួសជុល Push Subscription។');
 const registration=await navigator.serviceWorker.ready;
 const oldSubscription=await registration.pushManager.getSubscription();
 const oldEndpoint=oldSubscription?.endpoint||null;
 if(oldSubscription){
  const unsubscribed=await oldSubscription.unsubscribe();
  if(!unsubscribed)throw new Error('មិនអាចដក Push Subscription ចាស់ចេញពី Browser បានទេ។ សូមសាកល្បងម្តងទៀត។');
 }
 let newSubscription;
 try{
  newSubscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(DAILY_EXPENSE_VAPID_PUBLIC_KEY)});
 }catch(error){
  throw new Error('មិនអាចបង្កើត Push Subscription ថ្មីបានទេ៖ '+(error?.message||String(error)));
 }
 await registerCurrentSecurityDevice();
 const payload={user_id:userResult.user.id,device_id:getSecurityDeviceId(),endpoint:newSubscription.endpoint,subscription:newSubscription.toJSON(),updated_at:new Date().toISOString()};
 const {error:saveError}=await db.from('push_subscriptions').upsert(payload,{onConflict:'endpoint'});
 if(saveError){
  await newSubscription.unsubscribe();
  throw new Error('មិនអាចរក្សាទុក Push Subscription ថ្មីបានទេ៖ '+saveError.message);
 }
 if(oldEndpoint&&oldEndpoint!==newSubscription.endpoint){
  const {error:deleteError}=await db.from('push_subscriptions').delete().eq('endpoint',oldEndpoint);
  if(deleteError)console.warn('Old device push subscription cleanup failed:',deleteError);
 }
 await persistDailyExpenseNotificationSettings(true);
 $('dailyExpenseNotificationEnabled').checked=true;
 setDailyExpenseNotificationStatus('បានចុះឈ្មោះ Push Subscription ថ្មីលើឧបករណ៍នេះរួចរាល់។ សូមចុច Test Notification ដើម្បីផ្ទៀងផ្ទាត់។');
 showToast('បានជួសជុល Push Subscription លើឧបករណ៍នេះរួចរាល់។');
}

let appLoadingPromise=null,appVisible=false;
async function showApp(){
 if(appVisible)return;
 if(appLoadingPromise)return appLoadingPromise;
 document.documentElement.classList.add('data-loading');
 appLoadingPromise=(async()=>{
  $('loginPanel').classList.add('hidden');document.body.classList.add('app-authenticated');$('appPanel').classList.remove('hidden');$('logoutBtn').classList.remove('hidden');$('themeToggle').classList.remove('hidden');$('changePasswordBtn').classList.remove('hidden');
  await Promise.all([loadCategories(),loadTransactions(),loadSavingsGoals()]);
   void loadDailyExpenseNotificationSettings();
  void loadNotificationDashboard();
  void loadBackupReminderStatus();
  void loadAdvancedSecurityMonitor(true);
  subscribeCategories();appVisible=true;
 })();
 try{return await appLoadingPromise}
 finally{
  appLoadingPromise=null;
  document.documentElement.classList.remove('data-loading');
 }
}
function showLogin(){appVisible=false;if(categoryChannel&&db){db.removeChannel(categoryChannel);categoryChannel=null}document.body.classList.remove('app-authenticated');$('appPanel').classList.add('hidden');$('loginPanel').classList.remove('hidden');$('logoutBtn').classList.add('hidden');$('themeToggle').classList.add('hidden');$('changePasswordBtn').classList.add('hidden')}

function formatSecurityMonitorDate(value){
 if(!value)return 'មិនមានទិន្នន័យ';
 const date=new Date(value);
 if(Number.isNaN(date.getTime()))return 'មិនមានទិន្នន័យ';
 return new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Phnom_Penh'}).format(date);
}
function describeSecurityDevice(userAgent){
 const ua=String(userAgent||'');
 let browser='Browser មិនស្គាល់';
 if(/Edg\//i.test(ua))browser='Microsoft Edge';
 else if(/Chrome\//i.test(ua)&&!/Edg\//i.test(ua))browser='Google Chrome';
 else if(/Firefox\//i.test(ua))browser='Mozilla Firefox';
 else if(/Safari\//i.test(ua)&&!/Chrome\//i.test(ua))browser='Safari';
 let os='ប្រព័ន្ធប្រតិបត្តិការមិនស្គាល់';
 if(/Windows/i.test(ua))os='Windows';
 else if(/Android/i.test(ua))os='Android';
 else if(/iPhone|iPad|iPod/i.test(ua))os='iOS';
 else if(/Mac OS|Macintosh/i.test(ua))os='macOS';
 else if(/Linux/i.test(ua))os='Linux';
 return ua?browser+' · '+os:'ឧបករណ៍មិនស្គាល់';
}
function securityActionLabel(action){
 const labels={login:'Login',logout:'Logout',user_updated_password:'បានប្តូរ Password',user_recovery_requested:'ស្នើសុំកំណត់ Password',token_revoked:'បានបញ្ចប់ Session'};
 return labels[action]||action||'សកម្មភាពផ្សេងទៀត';
}
const SECURITY_DEVICE_ID_STORAGE_KEY='familyFinanceSecurityDeviceId';
const SECURITY_DEVICE_LABEL_STORAGE_KEY='familyFinanceSecurityDeviceLabel';
let securityDeviceIdFallback='';
function createSecurityDeviceId(){
 if(window.crypto?.randomUUID)return window.crypto.randomUUID();
 const bytes=new Uint8Array(16);
 if(window.crypto?.getRandomValues)window.crypto.getRandomValues(bytes);
 else for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
 bytes[6]=(bytes[6]&0x0f)|0x40;bytes[8]=(bytes[8]&0x3f)|0x80;
 return [...bytes].map((b,i)=>([4,6,8,10].includes(i)?'-':'')+b.toString(16).padStart(2,'0')).join('');
}
function getSecurityDeviceId(){
 try{let id=localStorage.getItem(SECURITY_DEVICE_ID_STORAGE_KEY);if(!id){id=createSecurityDeviceId();localStorage.setItem(SECURITY_DEVICE_ID_STORAGE_KEY,id)}return id}
 catch(error){if(!securityDeviceIdFallback)securityDeviceIdFallback=createSecurityDeviceId();return securityDeviceIdFallback}
}
function defaultSecurityDeviceLabel(){
 const ua=navigator.userAgent||'';
 if(/iPhone/i.test(ua))return 'iPhone';
 if(/iPad/i.test(ua))return 'iPad';
 if(/Android/i.test(ua))return 'Android';
 if(/Windows/i.test(ua))return 'Windows PC';
 if(/Macintosh|Mac OS/i.test(ua))return 'Mac';
 return 'ឧបករណ៍របស់ខ្ញុំ';
}
function getSecurityDeviceLabel(){
 try{return (localStorage.getItem(SECURITY_DEVICE_LABEL_STORAGE_KEY)||defaultSecurityDeviceLabel()).slice(0,60)}
 catch(error){return defaultSecurityDeviceLabel()}
}
async function registerCurrentSecurityDevice(label=getSecurityDeviceLabel()){
 if(!db)return;
 const deviceId=getSecurityDeviceId();
 const cleanLabel=String(label||'').trim().slice(0,60)||defaultSecurityDeviceLabel();
 const {error}=await db.rpc('register_security_device',{p_device_id:deviceId,p_device_label:cleanLabel});
 if(error)throw error;
 try{localStorage.setItem(SECURITY_DEVICE_LABEL_STORAGE_KEY,cleanLabel)}catch(error){}
 const input=$('securityMonitorDeviceLabelInput');
 if(input&&input.value!==cleanLabel)input.value=cleanLabel;
}
async function saveSecurityDeviceLabel(){
 const input=$('securityMonitorDeviceLabelInput');
 const label=String(input?.value||'').trim();
 if(!label){setMessage('securityMonitorMessage','សូមបញ្ចូលឈ្មោះឧបករណ៍ជាមុនសិន។',true);return}
 const button=$('securityMonitorSaveDeviceLabelBtn');
 if(button){button.disabled=true;button.textContent='កំពុងរក្សាទុក...'}
 try{
  await registerCurrentSecurityDevice(label);
  setMessage('securityMonitorMessage','បានរក្សាទុកឈ្មោះឧបករណ៍នេះរួចរាល់។');
  await loadAdvancedSecurityMonitor(true);
 }catch(error){setMessage('securityMonitorMessage','មិនអាចរក្សាទុកឈ្មោះឧបករណ៍បានទេ៖ '+(error.message||'Unknown error'),true)}
 finally{if(button){button.disabled=false;button.textContent='រក្សាទុកឈ្មោះ'}}
}
function renderAdvancedSecurityMonitor(data){
 const sessions=Array.isArray(data?.sessions)?data.sessions:[];
 const events=Array.isArray(data?.auth_events)?data.auth_events:[];
 const deviceMap=new Map();
 sessions.forEach(s=>{
  const key=s.device_id||('session:'+s.id);
  const existing=deviceMap.get(key);
  if(!existing)deviceMap.set(key,{...s,is_current:!!s.is_current});
  else existing.is_current=existing.is_current||!!s.is_current;
 });
 const devices=[...deviceMap.values()];
 const ips=[...new Set(devices.map(s=>s.ip_address).filter(Boolean))];
 $('securityMonitorSessionCount').textContent=String(sessions.length);
 $('securityMonitorDeviceCount').textContent=String(devices.length);
 $('securityMonitorEventCount').textContent=String(events.length);
 const signals=[];
 if(ips.length>1)signals.push('រកឃើញ IP Address ច្រើន។ ប្រសិនបើអ្នកប្រើបណ្តាញផ្សេងៗ សូមពិនិត្យថាតើសកម្មភាពទាំងនេះជារបស់អ្នកឬអត់។');
 const alert=$('securityMonitorAlert');
 alert.classList.toggle('is-attention',signals.length>0);
 alert.classList.toggle('is-normal',signals.length===0);
 alert.textContent=signals.length?'សូមពិនិត្យ៖ '+signals.join(' '):'បានស្គាល់ឧបករណ៍ចំនួន '+devices.length+'។ នេះមិនមែនជាការធានាថាគ្មានហានិភ័យឡើយ។';
 $('securityMonitorSessionRows').innerHTML=devices.length?devices.map((s,i)=>{
  const fallback=describeSecurityDevice(s.user_agent);
  const suffix=s.device_id?' · '+String(s.device_id).slice(0,6).toUpperCase():'';
  const label=s.device_label||fallback+suffix;
  return '<tr><td>'+String(i+1)+'</td><td>'+escapeHtml(label)+(s.device_label?'<span class="security-device-browser">'+escapeHtml(fallback)+'</span>':'')+'</td><td>'+escapeHtml(s.ip_address||'មិនមានទិន្នន័យ')+'</td><td>'+escapeHtml(formatSecurityMonitorDate(s.refreshed_at||s.updated_at||s.created_at))+'</td><td>'+(s.is_current?'<span class="security-current-session">ឧបករណ៍បច្ចុប្បន្ន</span>':'<span class="security-session-label">Session</span>')+'</td></tr>';
 }).join(''):'<tr><td colspan="5" class="empty">មិនមាន Session កំពុងប្រើទេ។</td></tr>';
 $('securityMonitorEventRows').innerHTML=events.length?events.map((e,i)=>'<tr><td>'+String(i+1)+'</td><td>'+escapeHtml(securityActionLabel(e.action))+'</td><td>'+escapeHtml(e.ip_address||'មិនមានទិន្នន័យ')+'</td><td>'+escapeHtml(formatSecurityMonitorDate(e.created_at))+'</td></tr>').join(''):'<tr><td colspan="4" class="empty">មិនទាន់មានកំណត់ត្រា Auth Audit Logs ក្នុង Database ទេ។</td></tr>';
 setMessage('securityMonitorMessage','បានធ្វើបច្ចុប្បន្នភាពចុងក្រោយ៖ '+formatSecurityMonitorDate(data?.generated_at));
}
let securityMonitorLoadPromise=null;
async function loadAdvancedSecurityMonitor(silent=false){
 if(!db||!$('securityMonitorSessionRows'))return;
 if(securityMonitorLoadPromise)return securityMonitorLoadPromise;
 securityMonitorLoadPromise=(async()=>{
  if(!silent){$('securityMonitorRefreshBtn').disabled=true;$('securityMonitorRefreshBtn').textContent='កំពុងផ្ទុក...';}
  try{
   await registerCurrentSecurityDevice();
   const {data,error}=await db.rpc('get_security_monitor_data');
   if(error)throw error;
   renderAdvancedSecurityMonitor(data||{});
  }catch(error){
   $('securityMonitorAlert').classList.remove('is-normal');
   $('securityMonitorAlert').classList.add('is-attention');
   $('securityMonitorAlert').textContent='មិនអាចទាញយកទិន្នន័យសុវត្ថិភាពបានទេ។ សូមព្យាយាមម្តងទៀត។';
   setMessage('securityMonitorMessage','មានបញ្ហាក្នុងការផ្ទុក៖ '+(error.message||'Unknown error'),true);
  }finally{
   if($('securityMonitorRefreshBtn')){$('securityMonitorRefreshBtn').disabled=false;$('securityMonitorRefreshBtn').textContent='↻ ធ្វើបច្ចុប្បន្នភាព';}
   securityMonitorLoadPromise=null;
  }
 })();
 return securityMonitorLoadPromise;
}
$('securityMonitorRefreshBtn').addEventListener('click',()=>void loadAdvancedSecurityMonitor());
$('securityMonitorSaveDeviceLabelBtn').addEventListener('click',()=>void saveSecurityDeviceLabel());


let categoriesLoadPromise=null,categoriesRealtimeRefreshPending=false;
async function loadCategories(){
 if(!db)return false;
 // Share an in-flight read while keeping Realtime changes from being missed.
 if(categoriesLoadPromise)return categoriesLoadPromise;
 categoriesLoadPromise=(async()=>{
  let loaded=false;
  do{
   categoriesRealtimeRefreshPending=false;
   const {data,error}=await db.from('categories').select('id,transaction_type,name').order('name',{ascending:true});
   if(error){setMessage('categoryMessage','មិនអាចផ្ទុកប្រភេទបាន៖ '+error.message,true);return false}
   allCategories=data||[];renderCategoryOptions();renderCategoryRows();loaded=true;
  }while(categoriesRealtimeRefreshPending);
  return loaded;
 })();
 try{return await categoriesLoadPromise}
 finally{categoriesLoadPromise=null}
}
function renderCategoryOptions(){
 const type=$('type').value;const current=$('category').value;
 const options=allCategories.filter(c=>c.transaction_type===type);
 $('category').innerHTML='<option value="">ជ្រើសរើសប្រភេទ</option>'+options.map(c=>'<option value="'+escapeHtml(c.name)+'">'+escapeHtml(c.name)+'</option>').join('');
 if(options.some(c=>c.name===current))$('category').value=current;
 const filter=$('transactionCategoryFilter');
 if(filter){
  const selected=filter.value;
  const filterType=$('transactionTypeFilter').value;
  const filterCategories=allCategories.filter(c=>!filterType||c.transaction_type===filterType);
  filter.innerHTML='<option value="">គ្រប់ប្រភេទ</option>'+filterCategories.map(c=>'<option value="'+escapeHtml(c.name)+'">'+escapeHtml(c.name)+(c.transaction_type==='income'?' · ចំណូល':' · ចំណាយ')+'</option>').join('');
  if(filterCategories.some(c=>c.name===selected))filter.value=selected;
  else filter.value='';
 }
}
function renderCategoryRows(){
  const rows=allCategories;
  $('categoryRows').innerHTML=['income','expense'].map(type=>{
    const title=type==='income'?'ប្រភេទចំណូល':'ប្រភេទចំណាយ';
    const items=rows.filter(c=>c.transaction_type===type);
    const pageCount=Math.max(1,Math.ceil(items.length/CATEGORY_TABLE_PAGE_SIZE));
    categoryTablePages[type]=Math.min(Math.max(1,categoryTablePages[type]||1),pageCount);
    const page=categoryTablePages[type];
    const startIndex=(page-1)*CATEGORY_TABLE_PAGE_SIZE;
    const visibleItems=items.slice(startIndex,startIndex+CATEGORY_TABLE_PAGE_SIZE);
    const body=visibleItems.length?visibleItems.map((c,index)=>'<tr><td class="category-table-number">'+(startIndex+index+1)+'</td><td class="category-table-name">'+escapeHtml(c.name)+'</td><td class="category-table-actions"><div class="category-actions"><button class="category-edit-btn" type="button" data-edit-category="'+c.id+'" aria-label="កែឈ្មោះ '+escapeHtml(c.name)+'" title="កែឈ្មោះប្រភេទ">✎ កែ</button><button class="category-delete-btn" type="button" data-delete-category="'+c.id+'" aria-label="លុប '+escapeHtml(c.name)+'" title="លុប"><svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg> លុប</button></div></td></tr>').join(''):'<tr><td colspan="3" class="empty">មិនទាន់មានប្រភេទទេ</td></tr>';
    const pagination=items.length>CATEGORY_TABLE_PAGE_SIZE?'<div class="transaction-pagination category-table-pagination" aria-label="ទំព័រ '+title+'"><span class="pagination-info">បង្ហាញ '+(startIndex+1)+'–'+Math.min(startIndex+CATEGORY_TABLE_PAGE_SIZE,items.length)+' នៃ '+items.length+' ប្រភេទ</span><div class="pagination-controls"><button type="button" data-category-page-type="'+type+'" data-category-page="'+(page-1)+'" '+(page===1?'disabled':'')+' aria-label="ទំព័រមុន">‹</button>'+Array.from({length:pageCount},(_,index)=>{const number=index+1;return '<button type="button" data-category-page-type="'+type+'" data-category-page="'+number+'" class="'+(number===page?'active':'')+'" '+(number===page?'aria-current="page"':'')+'>'+number+'</button>'}).join('')+'<button type="button" data-category-page-type="'+type+'" data-category-page="'+(page+1)+'" '+(page===pageCount?'disabled':'')+' aria-label="ទំព័របន្ទាប់">›</button></div></div>':'';
    return '<section class="category-table-section category-table-'+type+'"><div class="category-table-heading"><strong>'+title+'</strong><span class="category-table-count">'+items.length+' ប្រភេទ</span></div><div class="table-wrap category-table-wrap"><table class="category-settings-table"><thead><tr><th class="category-table-number">ល.រ</th><th>ឈ្មោះប្រភេទ</th><th class="category-table-actions">សកម្មភាព</th></tr></thead><tbody>'+body+'</tbody></table></div>'+pagination+'</section>';
  }).join('');
}
function addCategory(){
 const modal=ensureTransactionModal();
 const body=modal.querySelector('#transactionModalBody');
 body.innerHTML='<form id="categoryAddForm" class="form-grid"><label class="full">ប្រភេទ<select id="newCategoryType" required><option value="income">ប្រភេទចំណូល</option><option value="expense">ប្រភេទចំណាយ</option></select></label><label class="full">ឈ្មោះប្រភេទ<input id="newCategoryName" type="text" maxlength="80" required placeholder="បញ្ចូលឈ្មោះប្រភេទថ្មី"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-category-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">＋ រក្សាទុកប្រភេទ</button></div></form>';
 $('transactionModalTitle').textContent='បន្ថែមប្រភេទថ្មី';
 body.querySelector('[data-category-cancel]').addEventListener('click',()=>modal.close());
 body.querySelector('#categoryAddForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const type=body.querySelector('#newCategoryType').value;
  const name=body.querySelector('#newCategoryName').value.trim();
  if(!name){body.querySelector('#newCategoryName').focus();return}
  const submit=body.querySelector('button[type="submit"]');submit.disabled=true;submit.textContent='កំពុងរក្សាទុក...';
  const {error}=await db.from('categories').insert({transaction_type:type,name});
  if(error){setMessage('categoryMessage',error.code==='23505'?'ប្រភេទនេះមានរួចហើយ។':error.message,true);submit.disabled=false;submit.textContent='＋ រក្សាទុកប្រភេទ';return}
  modal.close();
  setMessage('categoryMessage','បានបន្ថែមប្រភេទ'+(type==='income'?'ចំណូល':'ចំណាយ')+'ថ្មីដោយជោគជ័យ។');
  await loadCategories();
 });
 if(!modal.open)modal.showModal();
 syncTransactionModalViewport();
}
function openCategoryModal(title,content,options={}){
 const modal=ensureTransactionModal();
 modal.dataset.fixedTop='';
 modal.dataset.receiptImageDialog='';
 modal.dataset.lockDismiss=options.lockDismiss?'true':'';
 modal.querySelector('#transactionModalTitle').textContent=title;
 modal.querySelector('#transactionModalBody').innerHTML=content;
 // On mobile, focus the dialog itself so opening it does not focus a password field or raise the keyboard.
 if(options.focusDialog){modal.setAttribute('tabindex','-1');modal.setAttribute('autofocus','');}
 if(!modal.open)modal.showModal();
 if(options.focusDialog)modal.removeAttribute('autofocus');
 syncTransactionModalViewport();
 return modal;
}
async function handleCategoryAction(e){
 const pageButton=e.target.closest('[data-category-page-type][data-category-page]');
 if(pageButton){
  const type=pageButton.dataset.categoryPageType;
  const page=Number(pageButton.dataset.categoryPage);
  if((type==='income'||type==='expense')&&Number.isInteger(page)&&page>=1&&page!==categoryTablePages[type]){
   categoryTablePages[type]=page;
   renderCategoryRows();
  }
  return;
 }
 const edit=e.target.closest('[data-edit-category]');
 const del=e.target.closest('[data-delete-category]');
 if(edit){
  const item=allCategories.find(c=>c.id===edit.dataset.editCategory);if(!item)return;
  const isMobileCategoryEdit=window.matchMedia('(max-width: 760px)').matches;
  const modal=openCategoryModal('កែឈ្មោះប្រភេទ','<form id="categoryEditForm" class="form-grid"><label class="full">ប្រភេទ<input type="text" value="'+(item.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'" disabled></label><label class="full">ឈ្មោះប្រភេទ<input id="editCategoryName" type="text" maxlength="80" required value="'+escapeHtml(item.name)+'"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-category-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">រក្សាទុកការកែប្រែ</button></div><p class="message full" id="categoryEditMessage" role="status"></p></form>',{focusDialog:isMobileCategoryEdit});
  const body=modal.querySelector('#transactionModalBody');
  body.querySelector('[data-category-cancel]').addEventListener('click',()=>modal.close());
  body.querySelector('#categoryEditForm').addEventListener('submit',async ev=>{
   ev.preventDefault();
   const input=body.querySelector('#editCategoryName'),clean=input.value.trim(),submit=body.querySelector('button[type="submit"]');
   if(!clean){input.focus();return}
   submit.disabled=true;submit.textContent='កំពុងរក្សាទុក...';
   const {error}=await db.from('categories').update({name:clean}).eq('id',item.id);
   if(error){setMessage('categoryEditMessage',error.code==='23505'?'ឈ្មោះប្រភេទនេះមានរួចហើយ។':error.message,true);submit.disabled=false;submit.textContent='រក្សាទុកការកែប្រែ';return}
   modal.close();setMessage('categoryMessage','បានកែឈ្មោះប្រភេទដោយជោគជ័យ។');await loadCategories();
  });
  if(!isMobileCategoryEdit)body.querySelector('#editCategoryName').focus({preventScroll:true});
 }
 if(del){
  const item=allCategories.find(c=>c.id===del.dataset.deleteCategory);if(!item)return;
  const {count,error:checkError}=await db.from('transactions').select('id',{count:'exact',head:true}).eq('transaction_type',item.transaction_type).eq('category',item.name);
  if(checkError){setMessage('categoryMessage',checkError.message,true);return}
  if(count>0){
   const modal=openCategoryModal('មិនអាចលុបប្រភេទនេះបានទេ','<div class="delete-confirm-content"><p>ប្រភេទ «'+escapeHtml(item.name)+'» មិនអាចលុបបានទេ។</p><p class="muted">ព្រោះប្រភេទនេះមានក្នុងប្រវត្តិប្រតិបត្តិការ។ សូមរក្សាទុកប្រវត្តិទិន្នន័យ ឬកែប្រភេទប្រតិបត្តិការជាមុនសិន។</p><div class="delete-confirm-actions"><button type="button" class="btn btn-primary" data-category-cancel>យល់ព្រម</button></div></div>');
   modal.querySelector('[data-category-cancel]').addEventListener('click',()=>modal.close());
   return;
  }
  const modal=openCategoryModal('បញ្ជាក់ការលុបប្រភេទ','<div class="delete-confirm-content"><p>តើអ្នកប្រាកដថាចង់លុបប្រភេទ «'+escapeHtml(item.name)+'» មែនទេ?</p><p class="muted">ប្រភេទ៖ '+(item.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'</p><div class="delete-confirm-actions"><button type="button" class="btn btn-light" data-category-cancel>បោះបង់</button><button type="button" class="btn btn-danger" data-category-delete>បញ្ជាក់លុប</button></div><p class="message" id="categoryDeleteMessage" role="status"></p></div>');
  const body=modal.querySelector('#transactionModalBody');
  body.querySelector('[data-category-cancel]').addEventListener('click',()=>modal.close());
  body.querySelector('[data-category-delete]').addEventListener('click',async ev=>{
   const button=ev.currentTarget;button.disabled=true;button.textContent='កំពុងលុប...';
   const {error}=await db.from('categories').delete().eq('id',item.id);
   if(error){setMessage('categoryDeleteMessage',error.message,true);button.disabled=false;button.textContent='បញ្ជាក់លុប';return}
   modal.close();setMessage('categoryMessage','បានលុបប្រភេទដោយជោគជ័យ។');await loadCategories();
  });
 }
}
function subscribeCategories(){
 if(!db||categoryChannel)return;
 categoryChannel=db.channel('family-finance-categories').on('postgres_changes',{event:'*',schema:'public',table:'categories'},()=>{if(categoriesLoadPromise)categoriesRealtimeRefreshPending=true;else loadCategories()}).subscribe();
}

let transactionsLoadPromise=null,transactionsReloadPending=false;
async function loadTransactions(){
 if(!db)return false;
 // Coalesce overlapping loads, but repeat once if another caller requests fresh data mid-load.
 if(transactionsLoadPromise){transactionsReloadPending=true;return transactionsLoadPromise}
 transactionsLoadPromise=(async()=>{
  let loaded=false;
  do{
   transactionsReloadPending=false;
   const pageSize=500,rows=[];
   try{
    for(let offset=0;;offset+=pageSize){
     const {data,error}=await db.from('transactions')
      .select('id,transaction_type,amount,currency,category,description,transaction_date,created_at')
      .order('created_at',{ascending:false,nullsFirst:false})
      .order('transaction_date',{ascending:false})
      .range(offset,offset+pageSize-1);
     if(error)throw error;
     rows.push(...(data||[]));
     if(!data||data.length<pageSize)break;
    }
    allTransactions=rows;
    populateMonthOptions();
    populateYearOptions();
    populateExportPeriodOptions();
    renderDashboard();
    loaded=true;
   }catch(error){
    $('transactionRows').innerHTML='<tr><td colspan="5" class="empty">'+escapeHtml(error.message)+'</td></tr>';
    console.error('Family Finance transactions load failed:',error);
    loaded=false;
   }
  }while(transactionsReloadPending);
  return loaded;
 })();
 try{return await transactionsLoadPromise}
 finally{transactionsLoadPromise=null}
}

function reportPeriodKhmerDigits(value){return String(value).replace(/[0-9]/g,digit=>'០១២៣៤៥៦៧៨៩'[Number(digit)])}
function resetReportPeriodPicker(picker){
 const type=picker?.dataset.picker,select=picker?.querySelector('select');if(!select)return;
 if(type==='month'){
  const current=localDate(new Date()).slice(0,7);
  if(picker.closest('#houseConstructionView')){if([...select.options].some(option=>option.value===current))select.value=current;}
  else{populateMonthOptions(current);select.value=current;}
 }else{
  const current=String(new Date().getFullYear());
  if([...select.options].some(option=>option.value===current))select.value=current;
 }
 select.dispatchEvent(new Event('change',{bubbles:true}));
}
function initReportPeriodPickers(){
 const roots=[document.querySelector('#dashboardView .month-tools'),document.querySelector('#summaryView .annual-year-filter'),document.querySelector('#houseConstructionView .house-report-period')].filter(Boolean);
 roots.forEach(root=>{
  if(root.dataset.pickersReady==='true')return;root.dataset.pickersReady='true';
  root.querySelectorAll('.report-period-trigger').forEach(button=>button.addEventListener('click',event=>{
  if(event.target.closest('[data-picker-clear]')){event.preventDefault();event.stopPropagation();resetReportPeriodPicker(button.closest('.report-period-picker'));return}
  const picker=button.closest('.report-period-picker'),popup=picker?.querySelector('.report-period-popup'),opening=popup?.classList.contains('hidden');closeReportPeriodPickers();
  if(opening){popup.classList.remove('hidden');button.setAttribute('aria-expanded','true');renderReportPeriodPopup(picker)}
 }));
  root.querySelectorAll('.report-period-clear').forEach(clear=>clear.addEventListener('keydown',event=>{
   if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();resetReportPeriodPicker(clear.closest('.report-period-picker'))}
  }));
  root.querySelectorAll('.report-period-picker>select').forEach(select=>select.addEventListener('change',syncReportPeriodPickerLabels));
  root.querySelectorAll('.report-period-popup').forEach(popup=>popup.addEventListener('click',event=>{
  // Prevent clicks on empty popup space from activating the wrapping label and opening the hidden native select.
  event.preventDefault();
  const choice=event.target.closest('[data-picker-month],[data-picker-year],[data-picker-step]');if(!choice)return;
  const picker=popup.closest('.report-period-picker'),type=picker?.dataset.picker;
  if(choice.hasAttribute('data-picker-step')){
   const heading=popup.querySelector('.report-period-popup-head strong');
   if(type==='month'){
    const parts=(heading?.dataset.month||picker.querySelector('select')?.value||$('monthFilter').value).split('-').map(Number),next=new Date(parts[0],parts[1]-1+Number(choice.dataset.pickerStep),1);
    if(heading)heading.dataset.month=next.getFullYear()+'-'+String(next.getMonth()+1).padStart(2,'0');
   }else{
    const year=Number(heading?.dataset.year||picker.querySelector('select')?.value||$('yearFilter').value);
    if(heading)heading.dataset.year=String(year+Number(choice.dataset.pickerStep));
   }
   renderReportPeriodPopup(picker);return;
  }
  const select=picker.querySelector('select');
  if(type==='month')select.value=choice.dataset.pickerMonth;else select.value=choice.dataset.pickerYear;
  select.dispatchEvent(new Event('change',{bubbles:true}));closeReportPeriodPickers();
  }));
 });
 document.addEventListener('click',event=>{if(!event.target.closest('.report-period-picker'))closeReportPeriodPickers()});
 document.addEventListener('keydown',event=>{if(event.key==='Escape')closeReportPeriodPickers()});
 syncReportPeriodPickerLabels();
}
function closeReportPeriodPickers(){document.querySelectorAll('.report-period-picker .report-period-popup').forEach(p=>p.classList.add('hidden'));document.querySelectorAll('.report-period-picker .report-period-trigger').forEach(b=>b.setAttribute('aria-expanded','false'))}
function syncReportPeriodPickerLabels(){
 document.querySelectorAll('#dashboardView .report-period-picker, #summaryView .annual-year-filter .report-period-picker, #houseConstructionView .house-report-period .report-period-picker').forEach(picker=>{
  const select=picker.querySelector('select'),label=picker.querySelector('.report-period-trigger-value');if(!select||!label)return;
  const monthNames=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
  if(picker.dataset.picker==='month'){
   const [year,month]=select.value.split('-').map(Number);
   label.textContent=(monthNames[month-1]||'')+' '+reportPeriodKhmerDigits(year);
  }else label.textContent=select.selectedOptions[0]?.textContent||'';
  const heading=picker.querySelector('.report-period-popup-head strong');
  if(heading&&picker.dataset.picker==='month'){
   const year=Number(select.value.slice(0,4));heading.dataset.month=select.value;heading.textContent='ឆ្នាំ '+reportPeriodKhmerDigits(year);
  }
  renderReportPeriodPopup(picker);
 });
}
function renderReportPeriodPopup(picker){
 if(!picker)return;const select=picker.querySelector('select'),type=picker.dataset.picker,popup=picker.querySelector('.report-period-popup');if(!select||!popup)return;
 if(type==='month'){
  const heading=popup.querySelector('.report-period-popup-head strong'),active=(heading?.dataset.month||select.value).split('-').map(Number),year=active[0],selectedMonth=active[1]-1;
  const months=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
  if(heading){heading.textContent='ឆ្នាំ '+reportPeriodKhmerDigits(year);heading.dataset.month=year+'-'+String(selectedMonth+1).padStart(2,'0')}
  popup.querySelector('.report-period-month-grid').innerHTML=months.map((name,index)=>{
   const value=year+'-'+String(index+1).padStart(2,'0');
   return '<button type="button" data-picker-month="'+value+'" class="'+(value===select.value?'is-selected':'')+'">'+name+'</button>';
  }).join('');
 }else{
  const heading=popup.querySelector('.report-period-popup-head strong');if(heading)heading.textContent='ជ្រើសរើសឆ្នាំ';
  popup.querySelector('.report-period-year-grid').innerHTML=[...select.options].map(option=>option.value).filter(Boolean).map(year=>'<button type="button" data-picker-year="'+year+'" class="'+(year===select.value?'is-selected':'')+'">'+reportPeriodKhmerDigits(year)+'</button>').join('');
 }
}
function populateMonthOptions(preferredValue){
 const currentMonth=localDate(new Date()).slice(0,7);
 const selected=preferredValue||$('monthFilter').value||currentMonth;
 const years=new Set([String(new Date().getFullYear()),...allTransactions.map(x=>(x.transaction_date||'').slice(0,4)).filter(y=>y.length===4&&Number.isInteger(Number(y))),selected.slice(0,4)]);
 const monthNames=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
 const months=[];
 [...years].sort((a,b)=>Number(b)-Number(a)).forEach(year=>{
  for(let month=1;month<=12;month++){
   const value=year+'-'+String(month).padStart(2,'0');
   months.push('<option value="'+value+'">'+monthNames[month-1]+'</option>');
  }
 });
 $('monthFilter').innerHTML=months.join('');
 $('monthFilter').value=selected;
 if(!$('monthFilter').value)$('monthFilter').value=currentMonth;
 syncReportPeriodStepButtons();
}

function stepReportPeriod(controlId,direction){
 const select=$(controlId);
 if(!select||!direction)return;
 if(controlId==='monthFilter'){
  const parts=(select.value||localDate(new Date()).slice(0,7)).split('-').map(Number);
  const targetDate=new Date(parts[0],parts[1]-1+direction,1);
  const target=targetDate.getFullYear()+'-'+String(targetDate.getMonth()+1).padStart(2,'0');
  populateMonthOptions(target);
  select.value=target;
  select.dispatchEvent(new Event('change',{bubbles:true}));
  return;
 }
 if(controlId==='yearFilter'){
  const target=String(Number(select.value)+direction);
  if([...select.options].some(option=>option.value===target)){
   select.value=target;
   select.dispatchEvent(new Event('change',{bubbles:true}));
  }
 }
}
function syncReportPeriodStepButtons(){
 document.querySelectorAll('.report-period-step[data-period-target="yearFilter"]').forEach(button=>{
  const select=$('yearFilter');
  const target=String(Number(select?.value)+Number(button.dataset.periodStep));
  button.disabled=!select||![...select.options].some(option=>option.value===target);
 });
}
function populateYearOptions(){
 const currentYear=String(new Date().getFullYear());
 const selected=$('yearFilter').value||currentYear;
 const annualSelected=$('annualYearFilter')?.value||currentYear;
 const years=new Set([currentYear,...allTransactions.map(x=>(x.transaction_date||'').slice(0,4)).filter(y=>y.length===4&&Number.isInteger(Number(y)))]);
 const options=[...years].sort((a,b)=>Number(b)-Number(a)).map(year=>'<option value="'+year+'">'+reportPeriodKhmerDigits(year)+'</option>').join('');
 $('yearFilter').innerHTML=options;
 $('yearFilter').value=years.has(selected)?selected:currentYear;
 const annualYearSelect=$('annualYearFilter');
 if(annualYearSelect){
  annualYearSelect.innerHTML=options;
  annualYearSelect.value=years.has(annualSelected)?annualSelected:currentYear;
 }
 syncReportPeriodStepButtons();
 syncAnnualYearStepButtons();
 syncReportPeriodPickerLabels();
}
function populateExportPeriodOptions(preferredMonth,preferredYear){
 const currentDate=localDate(new Date());
 const currentMonth=currentDate.slice(5,7);
 const monthSelect=$('exportMonthFilter'),yearSelect=$('exportYearFilter');
 if(!monthSelect||!yearSelect)return;
 const reportYears=new Set([String(new Date().getFullYear()),...allTransactions.map(item=>(item.transaction_date||'').slice(0,4)).filter(year=>year.length===4&&Number.isInteger(Number(year)))]);
 const selectedYear=String(preferredYear||yearSelect.value||currentDate.slice(0,4));
 const selectedMonth=String(preferredMonth||monthSelect.value||currentMonth).slice(-2).padStart(2,'0');
 const monthNames=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
 monthSelect.innerHTML=Array.from({length:12},(_,index)=>{
  const month=String(index+1).padStart(2,'0');
  return '<option value="'+selectedYear+'-'+month+'">'+monthNames[index]+'</option>';
 }).join('');
 monthSelect.value=selectedYear+'-'+selectedMonth;
 const yearOptions=[...reportYears].sort((a,b)=>Number(b)-Number(a)).map(year=>'<option value="'+year+'">'+year+'</option>').join('');
 yearSelect.innerHTML=yearOptions;
 yearSelect.value=reportYears.has(selectedYear)?selectedYear:String(new Date().getFullYear());
}
function handleExportYearChange(){
 const yearSelect=$('exportYearFilter'),monthSelect=$('exportMonthFilter');
 if(!yearSelect||!monthSelect)return;
 const month=(monthSelect.value||localDate(new Date())).slice(-2);
 populateExportPeriodOptions(month,yearSelect.value);
}
function stepAnnualYear(direction){
 const select=$('annualYearFilter');
 if(!select||!direction)return;
 const target=String(Number(select.value)+direction);
 if([...select.options].some(option=>option.value===target)){
  select.value=target;
  select.dispatchEvent(new Event('change',{bubbles:true}));
 }
}
function syncAnnualYearStepButtons(){
 const select=$('annualYearFilter');
 document.querySelectorAll('.annual-year-segmented [data-annual-year-step]').forEach(button=>{
  const target=String(Number(select?.value)+Number(button.dataset.annualYearStep));
  button.disabled=!select||![...select.options].some(option=>option.value===target);
 });
}


function getSavingsReportRows(period){
 const goalNames=new Map(savingsGoalsData.map(goal=>[goal.id,goal.title]));
 return savingsGoalContributionsData
  .filter(item=>(item.currency||'KHR').toUpperCase()==='KHR'&&(item.contribution_date||'').startsWith(period))
  .map(item=>({title:goalNames.get(item.goal_id)||'សន្សំសម្រាប់គ្រួសារ',amount:Number(item.amount)||0,date:item.contribution_date||'',note:item.note||''}))
  .sort((a,b)=>a.date.localeCompare(b.date));
}
function savingsReportRowsForExcel(items){
 return [
  ['ល.រ','ឈ្មោះគោលដៅសន្សំ','ចំនួនទឹកប្រាក់សន្សំ (KHR)','កាលបរិច្ឆេទដាក់ប្រាក់','កំណត់ចំណាំ (Note)'],
  ...items.map((item,index)=>[index+1,item.title,item.amount,item.date,item.note]),
  ['','','','',''],
  ['','ប្រតិបត្តិការសរុប',items.length,'',''],
  ['','គោលដៅសន្សំសរុប',items.reduce((sum,item)=>sum+item.amount,0),'','']
];
}

let xlsxLoadingPromise=null;
function loadXlsxLibrary(){
 if(window.XLSX)return Promise.resolve(window.XLSX);
 if(!xlsxLoadingPromise){
  xlsxLoadingPromise=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
   script.async=true;
   script.onload=()=>{
    if(window.XLSX)resolve(window.XLSX);
    else{ xlsxLoadingPromise=null; reject(new Error('Excel Library មិនអាចដំណើរការបានទេ។')); }
   };
   script.onerror=()=>{
    xlsxLoadingPromise=null;
    reject(new Error('មិនអាចភ្ជាប់ទៅ Excel Library បានទេ។ សូមពិនិត្យ Internet ហើយសាកល្បងម្ដងទៀត។'));
   };
   document.head.appendChild(script);
  });
 }
 return xlsxLoadingPromise;
}

async function exportAnnualExcel(){
 const year=String($('exportYearFilter').value||'').trim();
 if(!/^\d{4}$/.test(year)||Number(year)<2000||Number(year)>2100){setMessage('exportMessage','សូមជ្រើសរើសឆ្នាំត្រឹមត្រូវសម្រាប់ Export។',true);return}
 const rows=allTransactions.filter(x=>(x.transaction_date||'').startsWith(year));
 const savingsRows=getSavingsReportRows(year);
 if(!rows.length&&!savingsRows.length){setMessage('exportMessage','មិនមានប្រតិបត្តិការចំណូល ចំណាយ ឬសន្សំក្នុងឆ្នាំ '+year+' សម្រាប់ Export ទេ។',true);return}
 let XLSX;
 try{XLSX=await loadXlsxLibrary()}
 catch(error){setMessage('exportMessage',error.message,true);return}
 const sum=(items,type)=>items.filter(x=>x.transaction_type===type).reduce((n,x)=>n+(Number(x.amount)||0),0);
 const income=sum(rows,'income'),expense=sum(rows,'expense');
 const monthly=[['ខែ','ចំណូលសរុប','ចំណាយសរុប','សមតុល្យ','ចំនួនប្រតិបត្តិការ']];
 for(let m=1;m<=12;m++){const key=year+'-'+String(m).padStart(2,'0');const items=rows.filter(x=>(x.transaction_date||'').startsWith(key));monthly.push([key,sum(items,'income'),sum(items,'expense'),sum(items,'income')-sum(items,'expense'),items.length])}
 const grouped={};rows.forEach(x=>{const type=x.transaction_type==='income'?'ចំណូល':'ចំណាយ';const category=x.category||'មិនបានកំណត់';const key=type+'::'+category;if(!grouped[key])grouped[key]={type,category,total:0,count:0};grouped[key].total+=(Number(x.amount)||0);grouped[key].count++});
 const categories=[['ប្រភេទ','ឈ្មោះប្រភេទ','ចំនួនទឹកប្រាក់','ចំនួនប្រតិបត្តិការ'],...Object.values(grouped).sort((a,b)=>a.type.localeCompare(b.type)||b.total-a.total).map(x=>[x.type,x.category,x.total,x.count])];
 const details=[['កាលបរិច្ឆេទ','ប្រភេទ','ប្រភេទចំណូល/ចំណាយ','កំណត់ចំណាំ','ចំនួនទឹកប្រាក់','រូបិយប័ណ្ណ'],...rows.slice().sort((a,b)=>(a.transaction_date||'').localeCompare(b.transaction_date||'')).map(x=>[x.transaction_date||'',x.transaction_type==='income'?'ចំណូល':'ចំណាយ',x.category||'',x.description||'',Number(x.amount)||0,x.currency||'KHR'])];
 const summary=[['FAMILY FINANCE - ANNUAL REPORT'],['ឆ្នាំរបាយការណ៍',year],['រូបិយប័ណ្ណ','KHR (៛)'],[],['សូចនាករ','ចំនួនទឹកប្រាក់'],['ចំណូលសរុប',income],['ចំណាយសរុប',expense],['សមតុល្យសុទ្ធ',income-expense],['ចំនួនប្រតិបត្តិការ',rows.length],['ប្រតិបត្តិការសន្សំសរុប',savingsRows.length],['គោលដៅសន្សំសរុប',savingsRows.reduce((sum,item)=>sum+item.amount,0)],['កាលបរិច្ឆេទ Export',localDate(new Date())]];
 const wb=XLSX.utils.book_new();
 const savingsDetails=savingsReportRowsForExcel(savingsRows);
 const sheets=[['Summary',summary,[{wch:30},{wch:24}]],['Monthly Summary',monthly,[{wch:18},{wch:20},{wch:20},{wch:20},{wch:22}]],['By Category',categories,[{wch:16},{wch:28},{wch:22},{wch:22}]],['Transactions',details,[{wch:16},{wch:14},{wch:26},{wch:38},{wch:20},{wch:14}]],['Savings',savingsDetails,[{wch:10},{wch:30},{wch:24},{wch:22},{wch:38}]]];
 sheets.forEach(([name,data,cols])=>{const ws=XLSX.utils.aoa_to_sheet(data);ws['!cols']=cols;if(name==='Summary')['B6','B7','B8','B11'].forEach(ref=>{if(ws[ref])ws[ref].z='#,##0 "៛"'});if(name==='Monthly Summary'||name==='By Category'){for(let r=2;r<=data.length;r++){const refs=name==='Monthly Summary'?['B','C','D']:['C'];refs.forEach(col=>{if(ws[col+r])ws[col+r].z='#,##0 "៛"'})}}if(name==='Transactions'){for(let r=2;r<=data.length;r++)if(ws['E'+r])ws['E'+r].z='#,##0 "៛"';ws['!autofilter']={ref:'A1:F'+data.length}}if(name==='Savings'){for(let r=2;r<=savingsRows.length+1;r++)if(ws['C'+r])ws['C'+r].z='#,##0 "៛"';ws['!autofilter']={ref:'A1:E'+(savingsRows.length+1)};if(ws['C'+(savingsRows.length+4)])ws['C'+(savingsRows.length+4)].z='#,##0 "៛"'}XLSX.utils.book_append_sheet(wb,ws,name)});
 wb.Props={Title:'Family Finance Annual Report '+year,Subject:'Annual income and expense report',Author:'Family Finance'};
 XLSX.writeFile(wb,'Family-Finance-Annual-'+year+'.xlsx',{compression:true});
 setMessage('exportMessage','បានបង្កើតរបាយការណ៍ Excel ប្រចាំឆ្នាំ '+year+' ដោយជោគជ័យ។');
}

async function exportMonthlyExcel(){
 const month=$('exportMonthFilter').value;
 if(!month){setMessage('exportMessage','សូមជ្រើសរើសខែជាមុនសិន។',true);return}
 const rows=allTransactions.filter(x=>(x.transaction_date||'').startsWith(month));
 const savingsRows=getSavingsReportRows(month);
 if(!rows.length&&!savingsRows.length){setMessage('exportMessage','មិនមានប្រតិបត្តិការចំណូល ចំណាយ ឬសន្សំក្នុងខែនេះសម្រាប់ Export ទេ។',true);return}
 let XLSX;
 try{XLSX=await loadXlsxLibrary()}
 catch(error){setMessage('exportMessage',error.message,true);return}
 const income=rows.filter(x=>x.transaction_type==='income').reduce((sum,x)=>sum+(Number(x.amount)||0),0);
 const expense=rows.filter(x=>x.transaction_type==='expense').reduce((sum,x)=>sum+(Number(x.amount)||0),0);
 const summaryData=[
  ['FAMILY FINANCE - MONTHLY REPORT'],
  ['ខែរបាយការណ៍',month],
  ['រូបិយប័ណ្ណ','KHR (៛)'],
  [],
  ['សូចនាករ','ចំនួនទឹកប្រាក់'],
  ['ចំណូលសរុប',income],
  ['ចំណាយសរុប',expense],
  ['សមតុល្យសុទ្ធ',income-expense],
  ['ចំនួនប្រតិបត្តិការ',rows.length],
  ['ប្រតិបត្តិការសន្សំសរុប',savingsRows.length],
  ['គោលដៅសន្សំសរុប',savingsRows.reduce((sum,item)=>sum+item.amount,0)],
  ['កាលបរិច្ឆេទ Export',localDate(new Date())]
 ];
 const detailRows=[['កាលបរិច្ឆេទ','ប្រភេទ','ប្រភេទចំណូល/ចំណាយ','កំណត់ចំណាំ','ចំនួនទឹកប្រាក់','រូបិយប័ណ្ណ']];
 rows.slice().sort((a,b)=>(a.transaction_date||'').localeCompare(b.transaction_date||'')).forEach(x=>{
  detailRows.push([x.transaction_date||'',x.transaction_type==='income'?'ចំណូល':'ចំណាយ',x.category||'',x.description||'',Number(x.amount)||0,x.currency||'KHR']);
 });
 const grouped={};
 rows.forEach(x=>{
  const type=x.transaction_type==='income'?'ចំណូល':'ចំណាយ';
  const category=x.category||'មិនបានកំណត់';
  const key=type+'::'+category;
  if(!grouped[key])grouped[key]={type,category,total:0,count:0};
  grouped[key].total+=Number(x.amount)||0;
  grouped[key].count+=1;
 });
 const categoryRows=[['ប្រភេទ','ប្រភេទចំណូល/ចំណាយ','ចំនួនទឹកប្រាក់','ចំនួនប្រតិបត្តិការ']];
 Object.values(grouped).sort((a,b)=>a.type.localeCompare(b.type)||a.category.localeCompare(b.category)).forEach(x=>categoryRows.push([x.type,x.category,x.total,x.count]));
 const wb=XLSX.utils.book_new();
 const summarySheet=XLSX.utils.aoa_to_sheet(summaryData);
 const detailSheet=XLSX.utils.aoa_to_sheet(detailRows);
 const categorySheet=XLSX.utils.aoa_to_sheet(categoryRows);
 const savingsSheet=XLSX.utils.aoa_to_sheet(savingsReportRowsForExcel(savingsRows));
 summarySheet['!cols']=[{wch:28},{wch:22}];
 detailSheet['!cols']=[{wch:16},{wch:14},{wch:25},{wch:38},{wch:20},{wch:14}];
 categorySheet['!cols']=[{wch:14},{wch:28},{wch:22},{wch:22}];
 savingsSheet['!cols']=[{wch:10},{wch:30},{wch:24},{wch:22},{wch:38}];
 ['B6','B7','B8'].forEach(ref=>{if(summarySheet[ref])summarySheet[ref].z='#,##0 "៛"';});
 for(let r=2;r<=detailRows.length;r++){const cell=detailSheet['E'+r];if(cell)cell.z='#,##0 "៛"';}
 for(let r=2;r<=categoryRows.length;r++){const cell=categorySheet['C'+r];if(cell)cell.z='#,##0 "៛"';}
 detailSheet['!autofilter']={ref:'A1:F'+detailRows.length};
 categorySheet['!autofilter']={ref:'A1:D'+categoryRows.length};
 for(let r=2;r<=savingsRows.length+1;r++){const cell=savingsSheet['C'+r];if(cell)cell.z='#,##0 "៛"';}
 savingsSheet['!autofilter']={ref:'A1:E'+(savingsRows.length+1)};
 if(savingsSheet['C'+(savingsRows.length+4)])savingsSheet['C'+(savingsRows.length+4)].z='#,##0 "៛"';
 XLSX.utils.book_append_sheet(wb,summarySheet,'Summary');
 XLSX.utils.book_append_sheet(wb,detailSheet,'Transactions');
 XLSX.utils.book_append_sheet(wb,categorySheet,'By Category');
 XLSX.utils.book_append_sheet(wb,savingsSheet,'Savings');
 wb.Props={Title:'Family Finance Monthly Report '+month,Subject:'Monthly income and expense report',Author:'Family Finance'};
 XLSX.writeFile(wb,'Family-Finance-'+month+'.xlsx',{compression:true});
 setMessage('exportMessage','បានបង្កើតរបាយការណ៍ Excel ប្រចាំខែ '+month+' ដោយជោគជ័យ។');
}


function exportMonthlyPdf(){
 const month=$('exportMonthFilter').value;
 if(!month){setMessage('exportMessage','សូមជ្រើសរើសខែជាមុនសិន។',true);return}
 const rows=allTransactions.filter(x=>(x.transaction_date||'').startsWith(month));
 const savingsRows=getSavingsReportRows(month);
 if(!rows.length&&!savingsRows.length){setMessage('exportMessage','មិនមានប្រតិបត្តិការចំណូល ចំណាយ ឬសន្សំក្នុងខែនេះសម្រាប់ Export ទេ។',true);return}
 const incomeRows=rows.filter(x=>x.transaction_type==='income').sort((a,b)=>(a.transaction_date||'').localeCompare(b.transaction_date||''));
 const expenseRows=rows.filter(x=>x.transaction_type==='expense').sort((a,b)=>(a.transaction_date||'').localeCompare(b.transaction_date||''));
 const income=incomeRows.reduce((sum,x)=>sum+(Number(x.amount)||0),0);
 const expense=expenseRows.reduce((sum,x)=>sum+(Number(x.amount)||0),0);
 const savingsTotal=savingsRows.reduce((sum,item)=>sum+item.amount,0);
 const expenseGroups={};
 expenseRows.forEach(x=>{
  const category=(x.category||'មិនបានកំណត់').trim()||'មិនបានកំណត់';
  if(!expenseGroups[category])expenseGroups[category]={category,total:0,count:0};
  expenseGroups[category].total+=Number(x.amount)||0;
  expenseGroups[category].count+=1;
 });
 const topExpenseRows=Object.values(expenseGroups).sort((a,b)=>b.total-a.total||a.category.localeCompare(b.category));
 const topExpenseTotal=topExpenseRows.reduce((sum,x)=>sum+x.total,0);
 const buildDetailRows=(items,emptyLabel,totalLabel,total)=>(
  (items.length?items.map((x,index)=>'<tr><td class="row-number">'+(index+1)+'</td><td>'+escapeHtml(x.transaction_date||'')+'</td><td>'+escapeHtml(x.category||'')+'</td><td>'+escapeHtml(x.description||'—')+'</td><td class="number">'+money(x.amount)+'</td></tr>').join(''):'<tr><td colspan="5" class="empty">'+emptyLabel+'</td></tr>')+
  '<tr class="pdf-total-row"><td colspan="4">'+totalLabel+'</td><td class="number">'+money(total)+'</td></tr>'
 );
 const incomeHtml=buildDetailRows(incomeRows,'មិនមានប្រតិបត្តិការចំណូលក្នុងខែនេះទេ។','សរុបចំណូល',income);
 const expenseHtml=buildDetailRows(expenseRows,'មិនមានប្រតិបត្តិការចំណាយក្នុងខែនេះទេ។','សរុបចំណាយ',expense);
 const topExpenseHtml=topExpenseRows.length?topExpenseRows.map((x,index)=>{
  const percent=topExpenseTotal>0?(x.total/topExpenseTotal)*100:0;
  return '<tr><td class="row-number">'+(index+1)+'</td><td>'+escapeHtml(x.category)+'</td><td class="number">'+money(x.total)+'</td><td class="number">'+x.count+'</td><td class="number">'+percent.toFixed(1)+'%</td></tr>';
 }).join(''):'<tr><td colspan="5" class="empty">មិនមានប្រតិបត្តិការចំណាយក្នុងខែនេះទេ។</td></tr>';
 const topExpenseTableHtml=topExpenseHtml+'<tr class="pdf-total-row"><td colspan="2">សរុបចំណាយ</td><td class="number">'+money(expense)+'</td><td class="number">'+expenseRows.length+'</td><td class="number">'+(expense>0?'100.0%':'0.0%')+'</td></tr>';
 const detailTable=(title,body)=>'<section class="pdf-section"><h2>'+title+'</h2><table class="pdf-table"><thead><tr><th class="row-number">ល.រ.</th><th>កាលបរិច្ឆេទ</th><th>ប្រភេទ</th><th>កំណត់ចំណាំ</th><th class="number">ចំនួនទឹកប្រាក់</th></tr></thead><tbody>'+body+'</tbody></table></section>';
 const report=$('pdfReport');
 report.innerHTML=
  '<header class="pdf-header">'+
   '<div class="pdf-brand">家 <span>Family Finance</span></div>'+
   '<h1>របាយការណ៍ចំណូល និងចំណាយប្រចាំខែ</h1>'+
   '<p>ខែរបាយការណ៍៖ <strong>'+escapeHtml(month)+'</strong></p>'+
   '<p>រូបិយប័ណ្ណ៖ KHR (៛) · កាលបរិច្ឆេទបង្កើត៖ '+escapeHtml(localDate(new Date()))+'</p>'+
  '</header>'+
  '<section class="pdf-section"><h2>១. សង្ខេបហិរញ្ញវត្ថុ (Summary)</h2>'+
   '<div class="pdf-summary">'+
    '<div><span>ចំណូលសរុប</span><strong class="pdf-income">'+money(income)+'</strong></div>'+
    '<div><span>ចំណាយសរុប</span><strong class="pdf-expense">'+money(expense)+'</strong></div>'+
    '<div><span>សមតុល្យសុទ្ធ</span><strong>'+money(income-expense)+'</strong></div>'+
    '<div><span>ចំនួនប្រតិបត្តិការ</span><strong>'+rows.length+'</strong></div>'+
   '</div></section>'+
  detailTable('២. តារាងប្រតិបត្តិការចំណូល (Income)',incomeHtml)+
  detailTable('៣. តារាងប្រតិបត្តិការចំណាយ (Expenses)',expenseHtml)+
  '<section class="pdf-section"><h2>៤. ប្រតិបត្តិការសន្សំ (Savings)</h2>'+
   '<table class="pdf-table"><thead><tr><th class="row-number">ល.រ.</th><th>ឈ្មោះគោលដៅសន្សំ</th><th class="number">ចំនួនទឹកប្រាក់សន្សំ</th><th>កាលបរិច្ឆេទដាក់ប្រាក់</th><th>កំណត់ចំណាំ (Note)</th></tr></thead><tbody>'+
   (savingsRows.length?savingsRows.map((item,index)=>'<tr><td class="row-number">'+(index+1)+'</td><td>'+escapeHtml(item.title)+'</td><td class="number">'+money(item.amount)+'</td><td>'+escapeHtml(item.date)+'</td><td>'+escapeHtml(item.note||'—')+'</td></tr>').join(''):'<tr><td colspan="5" class="empty">មិនមានប្រតិបត្តិការសន្សំក្នុងខែនេះទេ។</td></tr>')+
   '<tr class="pdf-total-row"><td colspan="2">ប្រតិបត្តិការសរុប៖ '+savingsRows.length+'</td><td class="number">'+money(savingsTotal)+'</td><td colspan="2">គោលដៅសន្សំសរុប</td></tr>'+
   '</tbody></table></section>'+
  '<section class="pdf-section"><h2>៥. TOP EXPENSE CATEGORIES (ប្រភេទចំណាយច្រើនជាងគេក្នុងខែ)</h2>'+
   '<table class="pdf-table"><thead><tr><th class="row-number">ល.រ.</th><th>ប្រភេទចំណាយ</th><th class="number">ចំនួនទឹកប្រាក់</th><th class="number">ចំនួនប្រតិបត្តិការ</th><th class="number">ភាគរយ</th></tr></thead><tbody>'+topExpenseTableHtml+'</tbody></table></section>'+
  '<footer class="pdf-footer">Family Finance · របាយការណ៍សម្រាប់ប្រើប្រាស់ក្នុងគ្រួសារ</footer>';
 const oldTitle=document.title;
 report.classList.remove('hidden');
 document.title='Family-Finance-'+month;
 setMessage('exportMessage','សូមជ្រើសរើស “Save as PDF” ក្នុងផ្ទាំង Print ដើម្បីរក្សាទុករបាយការណ៍។');
 try{window.print()}catch(error){setMessage('exportMessage','មិនអាចបើកផ្ទាំង Print បានទេ៖ '+error.message,true)}
 report.classList.add('hidden');
 document.title=oldTitle;
}
function syncTopCategoryFilters(){
 const monthOptions=$('monthFilter').innerHTML;
 const yearOptions=$('yearFilter').innerHTML;
 document.querySelectorAll('.top-expense-panel[data-category-type]').forEach(panel=>{
  const monthSelect=panel.querySelector('.top-category-month');
  const yearSelect=panel.querySelector('.top-category-year');
  const modeSelect=panel.querySelector('.top-category-mode');
  if(!monthSelect||!yearSelect||!modeSelect)return;
  const previousMonth=monthSelect.value;
  const previousYear=yearSelect.value;
  monthSelect.innerHTML=monthOptions;
  yearSelect.innerHTML=yearOptions;
  monthSelect.value=previousMonth&&[...monthSelect.options].some(option=>option.value===previousMonth)?previousMonth:$('monthFilter').value;
  yearSelect.value=previousYear&&[...yearSelect.options].some(option=>option.value===previousYear)?previousYear:$('yearFilter').value;
  const yearly=modeSelect.value==='yearly';
  panel.querySelector('.top-category-month-control')?.classList.toggle('hidden',yearly);
  panel.querySelector('.top-category-year-control')?.classList.toggle('hidden',!yearly);
 });
}
function renderSmartFinancialInsights(){
 const select=$('smartInsightsMonth');
 if(!select)return;
 const monthOptions=$('monthFilter')?.innerHTML||'';
 const previousMonth=select.value;
 select.innerHTML=monthOptions;
 const month=[...select.options].some(option=>option.value===previousMonth)?previousMonth:($('monthFilter')?.value||localDate(new Date()).slice(0,7));
 select.value=month;
 if(!month)return;
 const [year,monthNumber]=month.split('-').map(Number);
 const previousDate=new Date(year,monthNumber-2,1);
 const previousMonthKey=previousDate.getFullYear()+'-'+String(previousDate.getMonth()+1).padStart(2,'0');
 const currentRows=allTransactions.filter(item=>(item.transaction_date||'').startsWith(month));
 const previousRows=allTransactions.filter(item=>(item.transaction_date||'').startsWith(previousMonthKey));
 const total=(rows,type)=>rows.filter(item=>item.transaction_type===type).reduce((sum,item)=>sum+(Number(item.amount)||0),0);
 const income=total(currentRows,'income'),expense=total(currentRows,'expense'),balance=income-expense;
 const previousIncome=total(previousRows,'income'),previousExpense=total(previousRows,'expense');
 const savings=savingsGoalContributionsData.filter(item=>(item.contribution_date||'').startsWith(month)&&(item.currency||'KHR').toUpperCase()==='KHR').reduce((sum,item)=>sum+(Number(item.amount)||0),0);
 const groups={};
 currentRows.filter(item=>item.transaction_type==='expense').forEach(item=>{const name=(item.category||'មិនបានកំណត់').trim()||'មិនបានកំណត់';groups[name]=(groups[name]||0)+(Number(item.amount)||0)});
 const top=Object.entries(groups).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0];
 const monthNames=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
 const periodLabel=monthNames[monthNumber-1]+' '+year;
 $('smartInsightsMetrics').innerHTML='<article class="smart-insight-card is-income"><span>ចំណូលសរុប · '+periodLabel+'</span><strong>'+money(income)+'</strong><small>'+currentRows.filter(item=>item.transaction_type==='income').length+' ប្រតិបត្តិការ</small></article><article class="smart-insight-card is-expense"><span>ចំណាយសរុប · '+periodLabel+'</span><strong>'+money(expense)+'</strong><small>'+currentRows.filter(item=>item.transaction_type==='expense').length+' ប្រតិបត្តិការ</small></article><article class="smart-insight-card is-balance"><span>ទឹកប្រាក់នៅសល់</span><strong>'+money(balance)+'</strong><small>'+(balance>=0?'ចំណូលលើសចំណាយ':'ចំណាយលើសចំណូល')+'</small></article><article class="smart-insight-card is-savings"><span>ប្រាក់សន្សំបានដាក់</span><strong>'+money(savings)+'</strong><small>'+(income>0?'ស្មើ '+(savings/income*100).toFixed(1)+'% នៃចំណូល':'មិនទាន់មានចំណូលសម្រាប់គណនា')+'</small></article>';
 const comparison=(label,current,previous)=>{if(previous===0)return '<p><strong>'+label+':</strong> '+money(current)+(current>0?' · មានទិន្នន័យថ្មីក្នុងខែនេះ':' · មិនមានទិន្នន័យក្នុងខែមុន និងខែនេះ')+'</p>';const change=((current-previous)/previous)*100;const direction=change>0?'កើនឡើង':change<0?'ថយចុះ':'មិនប្រែប្រួល';return '<p><strong>'+label+':</strong> '+direction+' '+Math.abs(change).toFixed(1)+'% <span class="muted">('+money(previous)+' → '+money(current)+')</span></p>'};
 $('smartInsightsComparison').innerHTML='<p class="muted">'+periodLabel+' ប្រៀបធៀបនឹង '+monthNames[previousDate.getMonth()]+' '+previousDate.getFullYear()+'</p>'+comparison('ចំណូល',income,previousIncome)+comparison('ចំណាយ',expense,previousExpense);
 $('smartInsightsTopCategory').innerHTML=top?'<strong>'+escapeHtml(top[0])+'</strong><p>'+money(top[1])+' · '+(expense>0?(top[1]/expense*100).toFixed(1):'0.0')+'% នៃចំណាយសរុប</p>':'មិនមានប្រតិបត្តិការចំណាយក្នុងខែនេះទេ។';
 let advice='សូមបន្តកត់ត្រាចំណូល និងចំណាយ ដើម្បីឱ្យការវិភាគកាន់តែមានប្រយោជន៍។';
 if(income===0&&expense===0)advice='មិនទាន់មានប្រតិបត្តិការក្នុងខែនេះទេ។ សូមបញ្ចូលទិន្នន័យ ដើម្បីទទួលបានអនុសាសន៍។';
 else if(expense>income)advice='ចំណាយលើសចំណូល '+money(expense-income)+'។ សូមពិនិត្យចំណាយមិនចាំបាច់ និងកំណត់ដែនកំណត់សម្រាប់ខែបន្ទាប់។';
 else if(top&&top[1]>0)advice='ពិនិត្យចំណាយប្រភេទ «'+escapeHtml(top[0])+'» ដែលមានចំនួនខ្ពស់ជាងគេ។ ប្រសិនបើកាត់បន្ថយ 5% អាចសន្សំបានប្រហែល '+money(top[1]*0.05)+'។';
 else if(savings===0)advice='ខែនេះមិនទាន់មានកំណត់ត្រាដាក់ប្រាក់សន្សំទេ។ អាចកំណត់ចំនួនសន្សំតូចមួយក្រោយទទួលចំណូល។';
 else advice='ល្អណាស់! មានកំណត់ត្រាដាក់ប្រាក់សន្សំ។ បន្តតាមដានចំណាយ ដើម្បីរក្សាសមតុល្យវិជ្ជមាន។';
 $('smartInsightsAdvice').textContent=advice;
 const health=$('smartInsightsHealth');
 if(!currentRows.length){health.textContent='ស្ថានភាពហិរញ្ញវត្ថុ៖ មិនទាន់មានទិន្នន័យប្រតិបត្តិការសម្រាប់ខែនេះ។';health.className='smart-insights-health is-neutral'}
 else if(balance<0){health.textContent='ស្ថានភាពហិរញ្ញវត្ថុ៖ ត្រូវប្រុងប្រយ័ត្ន · ចំណាយលើសចំណូល។';health.className='smart-insights-health is-warning'}
 else{health.textContent='ស្ថានភាពហិរញ្ញវត្ថុ៖ សមតុល្យវិជ្ជមាន · ចំណូលស្មើ ឬលើសចំណាយ។';health.className='smart-insights-health is-positive'}
}
$('smartInsightsMonth')?.addEventListener('change',renderSmartFinancialInsights);

function renderDashboard(){
 const month=$('monthFilter').value;
 const year=$('yearFilter').value||String(new Date().getFullYear());
 const annualYear=$('annualYearFilter')?.value||year;
 const rows=month?[]:allTransactions;
 const yearRows=[];
 let income=0,expense=0,yearIncome=0,yearExpense=0;
 for(const item of allTransactions){
  const date=item.transaction_date||'';
  const amount=Number(item.amount)||0;
  if(!month||date.startsWith(month)){
   if(month)rows.push(item);
   if(item.transaction_type==='income')income+=amount;
   else if(item.transaction_type==='expense')expense+=amount;
  }
  if(date.startsWith(annualYear)){
   yearRows.push(item);
   if(item.transaction_type==='income')yearIncome+=amount;
   else if(item.transaction_type==='expense')yearExpense+=amount;
  }
 }
 syncTopCategoryFilters();
 renderTopCategoryPanel('dashboardTopIncomeCategories');
 renderTopCategoryPanel('dashboardTopExpenseCategories');
 renderTopCategoryPanel('summaryTopIncomeCategories');
 renderTopCategoryPanel('summaryTopExpenseCategories');
 const activeView=document.querySelector('.app-view:not(.hidden)')?.id||'dashboardView';
 if(activeView==='dashboardView'){
  renderDailyActivity();
  $('monthIncome').textContent=money(income);$('monthExpense').textContent=money(expense);$('monthBalance').textContent=money(income-expense);
  $('monthRecordCount').textContent=rows.length+' ប្រតិបត្តិការ';
  const periodSavings=savingsGoalContributionsData.filter(item=>(item.currency||'KHR').toUpperCase()==='KHR'&&(!month||(item.contribution_date||'').startsWith(month))).reduce((sum,item)=>sum+(Number(item.amount)||0),0);
  $('dashboardOverviewIncome').textContent=money(income);
  $('dashboardOverviewExpense').textContent=money(expense);
  $('dashboardOverviewBalance').textContent=money(income-expense);
  $('dashboardOverviewCount').textContent=rows.length+' ប្រតិបត្តិការ';
  $('dashboardOverviewSavings').textContent=money(periodSavings);
  renderChart('dashboardFinanceChart');
 }else if(activeView==='summaryView'){
  $('yearIncome').textContent=money(yearIncome);$('yearExpense').textContent=money(yearExpense);$('yearBalance').textContent=money(yearIncome-yearExpense);
  $('yearRecordCount').textContent=yearRows.length+' ប្រតិបត្តិការ';
  renderSmartFinancialInsights();
  renderChart('financeChart');
 }else if(activeView==='transactionsView'){
  renderTransactionCalendar();
  renderRows(rows);
 }
}
window.addEventListener('family-finance:viewchange',()=>{renderDashboard();if(document.querySelector('#notificationsView:not(.hidden)'))void loadNotificationDashboard();});

document.addEventListener('change',event=>{
 const panel=event.target.closest('.top-expense-panel[data-category-type]');
 if(panel&&event.target.matches('.top-category-filter')){
  const list=panel.querySelector('.top-category-list');
  if(list)renderTopCategoryPanel(list.id);
 }
});
function renderTopCategoryPanel(targetId){
 const target=$(targetId);
 const panel=target?.closest('.top-expense-panel[data-category-type]');
 if(!target||!panel)return;
 const mode=panel.querySelector('.top-category-mode')?.value||'monthly';
 panel.querySelector('.top-category-month-control')?.classList.toggle('hidden',mode==='yearly');
 panel.querySelector('.top-category-year-control')?.classList.toggle('hidden',mode!=='yearly');
 const period=mode==='yearly'?panel.querySelector('.top-category-year')?.value:panel.querySelector('.top-category-month')?.value;
 const rows=allTransactions.filter(item=>(item.transaction_date||'').startsWith(period||''));
 renderTopExpenseCategory(rows,targetId,panel.dataset.categoryType,mode,period);
}
function renderTopExpenseCategory(rows,targetId='summaryTopExpenseCategories',type='expense',mode='monthly',period=''){
  const grouped={};
  const categoryColors=['#e45757','#3478d4','#159574','#e5a52f','#8b5cf6','#e56b9f','#0f9db5','#8b9a35','#d97736','#64748b'];
  rows.filter(x=>x.transaction_type===type).forEach(x=>{
   const name=(x.category||'មិនបានកំណត់').trim()||'មិនបានកំណត់';
   if(!grouped[name])grouped[name]={total:0,count:0};
   grouped[name].total+=Number(x.amount)||0;
   grouped[name].count+=1;
  });
  const sorted=Object.entries(grouped).sort((a,b)=>b[1].total-a[1].total||a[0].localeCompare(b[0]));
  const categoryTotal=sorted.reduce((sum,[,item])=>sum+item.total,0);
  const totalCount=sorted.reduce((sum,[,item])=>sum+item.count,0);
  const label=type==='income'?'ចំណូល':'ចំណាយ';
  const periodLabel=mode==='yearly'?'ក្នុងឆ្នាំ '+(period||''):'ក្នុងខែ '+(period||'');
  const totalSummary='<div class="top-category-total'+(type==='income'?' top-category-total--income':'')+'"><div class="top-category-metrics"><div class="top-category-metric"><span>សរុប'+label+periodLabel+'</span><strong>'+money(categoryTotal)+'</strong></div><div class="top-category-metric"><span>ចំនួនប្រតិបត្តិការសរុប</span><strong>'+totalCount+' ប្រតិបត្តិការ</strong></div></div></div>';
  $(targetId).innerHTML=sorted.length?totalSummary+sorted.map(([name,item],i)=>{
   const percent=categoryTotal>0?(item.total/categoryTotal)*100:0;
   const color=type==='income'?'#16A34A':categoryColors[i%categoryColors.length];
   return '<div class="top-category-row" style="--category-color:'+color+'"><span class="top-category-rank">'+(i+1)+'</span><span class="top-category-name">'+escapeHtml(name)+'<small class="top-category-meta">'+item.count+' ប្រតិបត្តិការ · '+percent.toFixed(1)+'%</small><span class="top-category-bar"><span style="width:'+percent.toFixed(2)+'%"></span></span></span><strong>'+money(item.total)+'</strong></div>';
  }).join(''):'<p class="muted">មិនទាន់មានទិន្នន័យ'+label+periodLabel+'ទេ។</p>';
}
function renderChart(canvasId='financeChart'){
 if(!window.Chart||!$(canvasId))return;
 const mode=$(canvasId==='dashboardFinanceChart'?'dashboardChartMode':'chartMode').value;
 const selectedYear=$('yearFilter').value||String(new Date().getFullYear());
 const grouped={};
 const ensurePeriod=key=>{
  if(!grouped[key])grouped[key]={income:0,expense:0,savings:0};
  return grouped[key];
 };
 if(mode==='monthly'){
  for(let m=1;m<=12;m++)ensurePeriod(selectedYear+'-'+String(m).padStart(2,'0'));
  allTransactions.forEach(item=>{
   const date=item.transaction_date||'';
   if(!date.startsWith(selectedYear))return;
   const period=grouped[date.slice(0,7)];
   if(!period)return;
   period[item.transaction_type==='income'?'income':'expense']+=(Number(item.amount)||0);
  });
  savingsGoalContributionsData.forEach(item=>{
   const date=item.contribution_date||'';
   if(!date.startsWith(selectedYear)||(item.currency||'KHR').toUpperCase()!=='KHR')return;
   const period=grouped[date.slice(0,7)];
   if(period)period.savings+=(Number(item.amount)||0);
  });
 }else{
  allTransactions.forEach(item=>{
   const year=(item.transaction_date||'').slice(0,4);
   if(!/^\d{4}$/.test(year))return;
   const period=ensurePeriod(year);
   period[item.transaction_type==='income'?'income':'expense']+=(Number(item.amount)||0);
  });
  savingsGoalContributionsData.forEach(item=>{
   const year=(item.contribution_date||'').slice(0,4);
   if(!/^\d{4}$/.test(year)||(item.currency||'KHR').toUpperCase()!=='KHR')return;
   ensurePeriod(year).savings+=(Number(item.amount)||0);
  });
 }
 const keys=Object.keys(grouped).sort();
 const months=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
 const labels=keys.map(key=>mode==='monthly'?months[Number(key.slice(5,7))-1]:key);
 const income=keys.map(key=>grouped[key].income);
 const expense=keys.map(key=>grouped[key].expense);
 const balance=keys.map(key=>grouped[key].income-grouped[key].expense);
 const savings=keys.map(key=>grouped[key].savings);
 const data={labels,datasets:[
  {label:'ចំណូល',data:income,backgroundColor:'#159574',borderRadius:6},
  {label:'ចំណាយ',data:expense,backgroundColor:'#e47768',borderRadius:6},
  {label:'ទឹកប្រាក់នៅសល់',data:balance,backgroundColor:'#4387d8',borderRadius:6},
  {label:'ប្រាក់សន្សំ',data:savings,backgroundColor:'#9b70c9',borderRadius:6}
 ]};
 const chartFont={family:"'Kantumruy Pro','Battambang',sans-serif",size:12,weight:'500'};
 // Draw mobile month labels at the exact center of each equal-width category slot.
 // The category slots are defined by the plot area, not by individual bar offsets.
 const mobileMonthLabelPlugin={
  id:'mobileMonthLabelCategoryCentering',
  afterDraw(chart){
   if(chart.width>760||chart.data.labels?.length!==12||chart.data.labels[0]!=='មករា')return;
   const area=chart.chartArea;
   if(!area||!Number.isFinite(area.left)||!Number.isFinite(area.right)||area.right<=area.left)return;
   const ctx=chart.ctx;
   const styles=getComputedStyle(chart.canvas);
   const categoryWidth=(area.right-area.left)/12;
   ctx.save();
   ctx.fillStyle=styles.getPropertyValue('--text-muted').trim()||'#718096';
   ctx.font="500 7px 'Kantumruy Pro','Battambang',sans-serif";
   // Khmer month glyphs can have uneven visual side bearings. Center the
   // visible glyph bounds, not only the text advance width, within each slot.
   ctx.direction='ltr';
   ctx.textAlign='center';
   ctx.textBaseline='top';
   const labelY=area.bottom+2;
   chart.data.labels.forEach((label,index)=>{
    const text=String(label);
    const center=area.left+categoryWidth*(index+0.5);
    const metrics=ctx.measureText(text);
    const left=Number.isFinite(metrics.actualBoundingBoxLeft)?metrics.actualBoundingBoxLeft:0;
    const right=Number.isFinite(metrics.actualBoundingBoxRight)?metrics.actualBoundingBoxRight:0;
    const visualCenterOffset=(right-left)/2;
    ctx.fillText(text,center-visualCenterOffset,labelY);
   });
   ctx.restore();
  }
 };
 const applyChartResponsiveLayout=(chart,width)=>{
  const mobile=width<=760;
  const x=chart.options.scales.x;
  const y=chart.options.scales.y;
  const legend=chart.options.plugins.legend;
  // Center the plot area within the full mobile chart canvas. The left y-axis
  // occupies space outside the plot; mirror that width on the right so the
  // twelve month categories as a group are centered across the chart.
  const layout=chart.options.layout;
  const currentPadding=layout.padding;
  const basePadding=currentPadding&&typeof currentPadding==='object'?currentPadding:{top:0,left:0,bottom:0};
  layout.padding={...basePadding,right:mobile?(Number.isFinite(y.width)?y.width:0):0};
  x.offset=true;
  if(mobile){
   x.grid.offset=true;
   x.ticks.crossAlign='center';
  }else{
   delete x.grid.offset;
   delete x.ticks.crossAlign;
  }
  x.ticks.align='center';
  x.ticks.autoSkip=!mobile;
  x.ticks.minRotation=0;
  x.ticks.maxRotation=mobile?0:50;
  x.ticks.padding=mobile?0:3;
  x.ticks.color=mobile?'rgba(0,0,0,0)':(getComputedStyle(chart.canvas).getPropertyValue('--text-muted').trim()||Chart.defaults.color);
  x.ticks.font=mobile?{...chartFont,size:7}:chartFont;
  y.ticks.padding=mobile?6:3;
  y.ticks.font=mobile?{...chartFont,size:10}:chartFont;
  legend.align='center';
  legend.padding=mobile?16:10;
  legend.labels.font=mobile?{...chartFont,size:12}:{...chartFont,size:10};
  legend.labels.padding=mobile?8:5;
  legend.labels.boxWidth=mobile?8:10;
  legend.labels.boxHeight=mobile?8:10;
 };
 if(charts[canvasId]){
  const chart=charts[canvasId];
  chart.data=data;
  applyChartResponsiveLayout(chart,$(canvasId).getBoundingClientRect().width);
  chart.update('none');
  return;
 }
 charts[canvasId]=new Chart($(canvasId),{type:'bar',data,plugins:[mobileMonthLabelPlugin],options:{
  responsive:true,
  maintainAspectRatio:false,
  onResize:(chart,size)=>applyChartResponsiveLayout(chart,size.width),
  layout:{padding:{top:0,left:0,right:0,bottom:0}},
  font:chartFont,
  plugins:{legend:{position:'bottom',padding:10,labels:{font:{...chartFont,size:10},boxWidth:10,boxHeight:10,padding:5,usePointStyle:true,pointStyle:'circle'}},tooltip:{callbacks:{label:c=>c.dataset.label+': '+money(c.raw)}}},
  scales:{x:{offset:true,grid:{},ticks:{align:'center',crossAlign:'center',autoSkip:false,minRotation:0,maxRotation:0,font:chartFont}},y:{beginAtZero:true,ticks:{font:chartFont,callback:v=>window.matchMedia('(max-width: 760px)').matches?new Intl.NumberFormat('en',{notation:'compact',compactDisplay:'short',maximumFractionDigits:1}).format(v):new Intl.NumberFormat('km-KH',{notation:'compact'}).format(v)}}}
 } });
 applyChartResponsiveLayout(charts[canvasId],$(canvasId).getBoundingClientRect().width);
 charts[canvasId].update('none');
}
function renderDailyActivity(){
 const grid=$('dailyTransactionCalendarGrid');if(!grid)return;
 const [year,month]=calendarMonth.split('-').map(Number),first=new Date(year,month-1,1),daysInMonth=new Date(year,month,0).getDate(),offset=(first.getDay()+6)%7;
 const monthRows=allTransactions.filter(x=>(x.transaction_date||'').startsWith(calendarMonth));
 const names=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
 $('dailyCalendarMonthLabel').textContent=names[month-1]+' '+year;
 const daily={};monthRows.forEach(x=>{const day=Number((x.transaction_date||'').slice(8,10));if(!day)return;if(!daily[day])daily[day]={income:0,expense:0,count:0};daily[day][x.transaction_type==='income'?'income':'expense']+=(Number(x.amount)||0);daily[day].count++});
 const cells=[];for(let n=0;n<offset;n++)cells.push('<span class="calendar-empty" aria-hidden="true"></span>');
 for(let day=1;day<=daysInMonth;day++){const item=daily[day]||{income:0,expense:0,count:0},date=calendarMonth+'-'+String(day).padStart(2,'0'),active=selectedActivityDate===date;cells.push('<button type="button" class="calendar-day'+(item.count?' has-records':'')+(active?' selected':'')+'" data-daily-calendar-date="'+date+'" aria-label="'+date+', '+item.count+' ប្រតិបត្តិការ" aria-pressed="'+active+'"><span class="calendar-day-number">'+day+'</span>'+(item.count?'<span class="calendar-day-count">'+item.count+' កំណត់ត្រា</span><span class="calendar-day-totals">'+(item.income?'<i class="calendar-income-dot"></i>':'')+(item.expense?'<i class="calendar-expense-dot"></i>':'')+'</span>':'')+'</button>')}
 grid.innerHTML=cells.join('');$('dailyCalendarSelectionMessage').textContent=selectedActivityDate?'កំពុងបង្ហាញប្រតិបត្តិការថ្ងៃ '+selectedActivityDate:'ជ្រើសរើសថ្ងៃណាមួយ ដើម្បីមើលប្រតិបត្តិការតាមថ្ងៃ';
 const filtered=selectedActivityDate?allTransactions.filter(x=>(x.transaction_date||'')===selectedActivityDate):allTransactions,inc=filtered.filter(x=>x.transaction_type==='income').reduce((s,x)=>s+(Number(x.amount)||0),0),exp=filtered.filter(x=>x.transaction_type==='expense').reduce((s,x)=>s+(Number(x.amount)||0),0);
 $('dailyTransactionSummary').innerHTML='<article class="search-total income"><span>ចំណូលសរុប</span><strong>'+money(inc)+'</strong></article><article class="search-total expense"><span>ចំណាយសរុប</span><strong>'+money(exp)+'</strong></article><article class="search-total balance"><span>សមតុល្យសុទ្ធ</span><strong>'+money(inc-exp)+'</strong></article><article class="search-total count"><span>ចំនួនប្រតិបត្តិការ</span><strong>'+filtered.length+' ប្រតិបត្តិការ</strong></article>';
 const perPage=getResponsivePaginationPageSize();
 const pageCount=Math.ceil(filtered.length/perPage);
 dailyTransactionPage=Math.max(1,Math.min(dailyTransactionPage,Math.max(1,pageCount)));
 const startIndex=(dailyTransactionPage-1)*perPage;
 const rows=filtered.slice(startIndex,startIndex+perPage);
 $('dailyTransactionRows').innerHTML=rows.length?rows.map((x,n)=>'<tr><td class="transaction-number" data-label="ល.រ">'+(startIndex+n+1)+'</td><td class="transaction-date-time" data-label="កាលបរិច្ឆេទ"><span class="transaction-date-value">'+escapeHtml(x.transaction_date||'')+(formatRecentActivityTime(x.created_at)?'<span class="muted transaction-time">'+escapeHtml(formatRecentActivityTime(x.created_at))+'</span>':'')+'</span></td><td data-label="ព័ត៌មាន"><strong>'+escapeHtml(x.category)+'</strong></td><td class="'+(x.transaction_type==='income'?'amount-in':'amount-out')+'" data-label="ប្រភេទ">'+(x.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'</td><td class="'+(x.transaction_type==='income'?'amount-in':'amount-out')+'" data-label="ចំនួន">'+(x.transaction_type==='income'?'+':'−')+money(x.amount)+'</td><td data-label="កំណត់ចំណាំ">'+escapeHtml(x.description||'—')+'</td></tr>').join(''):'<tr><td colspan="6" class="empty">'+(selectedActivityDate?'មិនមានប្រតិបត្តិការនៅថ្ងៃ '+escapeHtml(selectedActivityDate)+' ទេ។':'មិនទាន់មានប្រតិបត្តិការទេ។')+'</td></tr>';
 const firstPage=Math.max(1,dailyTransactionPage-2);
 const lastPage=Math.min(pageCount,firstPage+4);
 const pageButtons=[];
 for(let page=firstPage;page<=lastPage;page++)pageButtons.push('<button type="button" class="pagination-page'+(page===dailyTransactionPage?' active':'')+'" data-daily-page="'+page+'" aria-label="ទំព័រ '+page+'" aria-current="'+(page===dailyTransactionPage?'page':'false')+'">'+page+'</button>');
 $('dailyTransactionPagination').innerHTML=filtered.length?'<span class="pagination-info">បង្ហាញ '+(startIndex+1)+'–'+Math.min(startIndex+perPage,filtered.length)+' ក្នុង '+filtered.length+' កំណត់ត្រា</span><div class="pagination-controls"><button type="button" class="pagination-nav" data-daily-page="'+(dailyTransactionPage-1)+'" '+(dailyTransactionPage===1?'disabled':'')+'>មុន</button>'+pageButtons.join('')+'<button type="button" class="pagination-nav" data-daily-page="'+(dailyTransactionPage+1)+'" '+(dailyTransactionPage===pageCount?'disabled':'')+'>បន្ទាប់</button></div>':'';
}
$('dailyCalendarPrev').addEventListener('click',()=>{const [y,m]=calendarMonth.split('-').map(Number),d=new Date(y,m-2,1);calendarMonth=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');renderDailyActivity()});
$('dailyCalendarNext').addEventListener('click',()=>{const [y,m]=calendarMonth.split('-').map(Number),d=new Date(y,m,1);calendarMonth=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');renderDailyActivity()});
$('dailyCalendarClearFilter').addEventListener('click',()=>{selectedActivityDate='';calendarMonth=localDate(new Date()).slice(0,7);dailyTransactionPage=1;renderDailyActivity()});
$('dailyTransactionCalendarGrid').addEventListener('click',e=>{const day=e.target.closest('[data-daily-calendar-date]');if(!day)return;selectedActivityDate=day.dataset.dailyCalendarDate;dailyTransactionPage=1;renderDailyActivity()});
$('dailyTransactionPagination').addEventListener('click',e=>{const button=e.target.closest('[data-daily-page]');if(!button||button.disabled)return;dailyTransactionPage=Number(button.dataset.dailyPage)||1;renderDailyActivity()});
function renderTransactionCalendar(){
 const grid=$('transactionCalendarGrid');if(!grid)return;
 const [year,month]=calendarMonth.split('-').map(Number);
 const first=new Date(year,month-1,1),daysInMonth=new Date(year,month,0).getDate();
 const offset=(first.getDay()+6)%7;
 const monthRows=allTransactions.filter(x=>(x.transaction_date||'').startsWith(calendarMonth));
 const monthNames=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
 $('calendarMonthLabel').textContent=monthNames[month-1]+' '+year;
 const daily={};
 monthRows.forEach(x=>{const day=Number((x.transaction_date||'').slice(8,10));if(!day)return;if(!daily[day])daily[day]={income:0,expense:0,count:0};daily[day][x.transaction_type==='income'?'income':'expense']+=(Number(x.amount)||0);daily[day].count++});
 const selected=transactionDateFilterActive&&$('dateFromFilter').value&&$('dateFromFilter').value===$('dateToFilter').value?$('dateFromFilter').value:'';
 const cells=[];
 for(let i=0;i<offset;i++)cells.push('<span class="calendar-empty" aria-hidden="true"></span>');
 for(let day=1;day<=daysInMonth;day++){
  const item=daily[day]||{income:0,expense:0,count:0};
  const date=calendarMonth+'-'+String(day).padStart(2,'0');
  const active=selected===date;
  cells.push('<button type="button" class="calendar-day'+(item.count?' has-records':'')+(active?' selected':'')+'" data-calendar-date="'+date+'" aria-label="'+date+', '+item.count+' ប្រតិបត្តិការ" aria-pressed="'+active+'"><span class="calendar-day-number">'+day+'</span>'+(item.count?'<span class="calendar-day-count">'+item.count+' កំណត់ត្រា</span><span class="calendar-day-totals">'+(item.income?'<i class="calendar-income-dot"></i>':'')+(item.expense?'<i class="calendar-expense-dot"></i>':'')+'</span>':'')+'</button>');
 }
 grid.innerHTML=cells.join('');
 const clear=$('calendarSelectionMessage');
 clear.textContent=selected?'កំពុងបង្ហាញប្រតិបត្តិការថ្ងៃ '+selected:'ជ្រើសរើសថ្ងៃណាមួយ ដើម្បីត្រងប្រតិបត្តិការ';
}
function changeCalendarMonth(delta){
 const [year,month]=calendarMonth.split('-').map(Number);
 const date=new Date(year,month-1+delta,1);
 calendarMonth=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0');
 renderTransactionCalendar();
}
$('calendarPrev').addEventListener('click',()=>changeCalendarMonth(-1));
$('calendarNext').addEventListener('click',()=>changeCalendarMonth(1));
$('calendarClearFilter').addEventListener('click',()=>{
 $('dateFromFilter').value='';$('dateToFilter').value='';transactionDateFilterActive=false;transactionPage=1;renderDashboard();
});
$('transactionCalendarGrid').addEventListener('click',event=>{
 const day=event.target.closest('[data-calendar-date]');if(!day)return;
 const date=day.dataset.calendarDate;
 $('dateFromFilter').value=date;$('dateToFilter').value=date;transactionDateFilterActive=true;transactionPage=1;renderDashboard();
});
function renderRows(rows){
 const query=$('transactionSearch').value.trim().toLowerCase();
 const type=$('transactionTypeFilter').value;
 const category=$('transactionCategoryFilter').value;
 const from=transactionDateFilterActive?$('dateFromFilter').value:'';
 const to=transactionDateFilterActive?$('dateToFilter').value:'';
 const filtered=rows.filter(x=>{
  const searchable=[x.category,x.description,x.amount,x.transaction_type].join(' ').toLowerCase();
  return (!query||searchable.includes(query))&&(!type||x.transaction_type===type)&&(!category||x.category===category)&&(!from||x.transaction_date>=from)&&(!to||x.transaction_date<=to);
 }).sort((a,b)=>String(b.transaction_date||'').localeCompare(String(a.transaction_date||'')));
 const incomeTotal=filtered.filter(x=>x.transaction_type==='income').reduce((s,x)=>s+(Number(x.amount)||0),0);
 const expenseTotal=filtered.filter(x=>x.transaction_type==='expense').reduce((s,x)=>s+(Number(x.amount)||0),0);
 const netTotal=incomeTotal-expenseTotal;
 $('transactionSummary').innerHTML='<article class="search-total income"><span>ចំណូលសរុប</span><strong>'+money(incomeTotal)+'</strong></article><article class="search-total expense"><span>ចំណាយសរុប</span><strong>'+money(expenseTotal)+'</strong></article><article class="search-total balance"><span>ទឹកប្រាក់នៅសល់</span><strong>'+money(netTotal)+'</strong></article><article class="search-total count"><span>ចំនួនប្រតិបត្តិការ</span><strong>'+filtered.length+' ប្រតិបត្តិការ</strong></article>';
 const perPage=getResponsivePaginationPageSize();
 const pageCount=Math.ceil(filtered.length/perPage);
 transactionPage=Math.max(1,Math.min(transactionPage,Math.max(1,pageCount)));
 if(!filtered.length){
  $('transactionRows').innerHTML='<tr><td colspan="7" class="empty">រកមិនឃើញប្រតិបត្តិការដែលត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ</td></tr>';
  $('transactionPagination').innerHTML='';
  return;
 }
 const startIndex=(transactionPage-1)*perPage;
 const pageRows=filtered.slice(startIndex,startIndex+perPage);
 $('transactionRows').innerHTML=pageRows.map((x,index)=>`<tr><td class="transaction-number">${startIndex+index+1}</td><td class="transaction-date-time">${escapeHtml(x.transaction_date||'')}${formatRecentActivityTime(x.created_at)?'<span class="muted transaction-time">'+escapeHtml(formatRecentActivityTime(x.created_at))+'</span>':''}</td><td><strong>${escapeHtml(x.category)}</strong></td><td class="${x.transaction_type==='income'?'amount-in':'amount-out'}">${x.transaction_type==='income'?'ចំណូល':'ចំណាយ'}</td><td class="${x.transaction_type==='income'?'amount-in':'amount-out'}">${x.transaction_type==='income'?'+':'−'}${money(x.amount)}</td><td>${escapeHtml(x.description||'—')}</td><td><div class="transaction-row-actions"><button class="edit" data-edit="${x.id}" aria-label="កែប្រែប្រតិបត្តិការ" title="កែប្រែ">✎ កែ</button><button class="duplicate" data-duplicate="${x.id}" aria-label="ចម្លងប្រតិបត្តិការ" title="ចម្លងប្រតិបត្តិការ">⧉ ចម្លង</button><button class="delete" data-delete="${x.id}" aria-label="លុបប្រតិបត្តិការ" title="លុប"><svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg> លុប</button></div></td></tr>`).join('');
 const pageButtons=[];
 const firstPage=Math.max(1,transactionPage-2);
 const lastPage=Math.min(pageCount,firstPage+4);
 for(let page=firstPage;page<=lastPage;page++)pageButtons.push('<button type="button" class="pagination-page'+(page===transactionPage?' active':'')+'" data-page="'+page+'" aria-label="ទំព័រ '+page+'" aria-current="'+(page===transactionPage?'page':'false')+'">'+page+'</button>');
 $('transactionPagination').innerHTML='<span class="pagination-info">បង្ហាញ '+(startIndex+1)+'–'+Math.min(startIndex+perPage,filtered.length)+' ក្នុង '+filtered.length+' ប្រតិបត្តិការ</span><div class="pagination-controls"><button type="button" class="pagination-nav" data-page="'+(transactionPage-1)+'" '+(transactionPage===1?'disabled':'')+'>មុន</button>'+pageButtons.join('')+'<button type="button" class="pagination-nav" data-page="'+(transactionPage+1)+'" '+(transactionPage===pageCount?'disabled':'')+'>បន្ទាប់</button></div>';
}
let transactionModal=null,transactionFormHome=null,transactionFormNext=null;
function ensureTransactionModal(){
 if(transactionModal)return transactionModal;
 transactionFormHome=$('transactionForm').parentNode;transactionFormNext=$('transactionForm').nextSibling;
 transactionModal=document.createElement('dialog');transactionModal.className='transaction-modal';
 transactionModal.innerHTML='<div class="transaction-modal-head"><h3 id="transactionModalTitle">ប្រតិបត្តិការ</h3><button type="button" class="transaction-modal-close" aria-label="បិទ">×</button></div><div class="transaction-modal-body" id="transactionModalBody"></div>';
 document.body.appendChild(transactionModal);
 transactionModal.querySelector('.transaction-modal-close').addEventListener('click',()=>transactionModal.close());
 transactionModal.addEventListener('click',e=>{if(e.target===transactionModal&&transactionModal.dataset.lockDismiss!=='true')transactionModal.close()});
 transactionModal.addEventListener('cancel',e=>{if(transactionModal.dataset.lockDismiss==='true')e.preventDefault()});
 transactionModal.addEventListener('close',()=>{delete transactionModal.dataset.menuScope;if($('transactionForm').parentNode===transactionModal.querySelector('#transactionModalBody')){transactionFormHome.insertBefore($('transactionForm'),transactionFormNext);resetTransactionForm()}});
 return transactionModal;
}
function syncTransactionModalViewport(){
 if(!transactionModal?.open||window.innerWidth>760)return;
 const viewport=window.visualViewport;
 const viewportTop=viewport?viewport.offsetTop:0;
 const viewportLeft=viewport?viewport.offsetLeft:0;
 const viewportWidth=viewport?viewport.width:window.innerWidth;
 const viewportHeight=viewport?viewport.height:window.innerHeight;
 const width=Math.min(560,Math.max(240,viewportWidth-16));
 transactionModal.style.position='fixed';
 transactionModal.style.width=width+'px';
 transactionModal.style.left=(viewportLeft+(viewportWidth-width)/2)+'px';
 transactionModal.style.right='auto';
 transactionModal.style.bottom='auto';
 transactionModal.style.margin='0';
 // Lock a fresh center position for each opening. Later keyboard/viewport
 // events may shrink the dialog but must never move its top position.
 // Apply the visual viewport height limit before measuring. Measuring first
 // can use the larger layout-viewport height and leave the dialog off-center
 // after the max-height is reduced (for example, after a mobile keyboard opens).
 transactionModal.style.maxHeight=Math.max(180,viewportHeight-16)+'px';
 const modalHeight=transactionModal.getBoundingClientRect().height;
 let top=Number.parseFloat(transactionModal.dataset.fixedTop);
 if(!Number.isFinite(top)){
  top=viewportTop+Math.max(8,(viewportHeight-modalHeight)/2-(transactionModal.dataset.receiptImageDialog==='true'?viewportHeight*0.10:0));
  transactionModal.dataset.fixedTop=String(top);
 }
 transactionModal.style.top=top+'px';
}
if(window.visualViewport){
 window.visualViewport.addEventListener('resize',syncTransactionModalViewport,{passive:true});
 window.visualViewport.addEventListener('scroll',syncTransactionModalViewport,{passive:true});
}
window.addEventListener('resize',syncTransactionModalViewport,{passive:true});
function openTransactionModal(title){
 const modal=ensureTransactionModal();
 modal.dataset.menuScope='transactions';
 modal.dataset.receiptImageDialog='false';
 modal.dataset.lockDismiss='';
 // Discard every inline measurement from the previous opening so repeated
 // Edit/Copy actions always start from a clean, centered layout.
 modal.dataset.fixedTop='';
 modal.style.top='';
 modal.style.left='';
 modal.style.right='';
 modal.style.bottom='';
 modal.style.width='';
 modal.style.maxHeight='';
 modal.style.margin='';
 $('transactionModalTitle').textContent=title;
 modal.dataset.mobileCenter=title==='កែប្រែប្រតិបត្តិការ'?'true':'false';
 const modalBody=modal.querySelector('#transactionModalBody');
 // Replace any previously open popup content before showing the transaction form.
 modalBody.innerHTML='';
 modalBody.appendChild($('transactionForm'));
 if(!modal.open)modal.showModal();
 // Wait for the dialog and moved form to finish layout before measuring it.
 requestAnimationFrame(()=>requestAnimationFrame(syncTransactionModalViewport));
}
function closeTransactionModal(){if(transactionModal?.open)transactionModal.close()}
function showSimpleConfirmation(title,message,detail=''){
 const modal=ensureTransactionModal();
 modal.dataset.lockDismiss='';
 modal.dataset.fixedTop='';
 modal.querySelector('#transactionModalTitle').textContent=title;
 modal.querySelector('#transactionModalBody').innerHTML='<div class="delete-confirm-content"><p>'+escapeHtml(message)+'</p>'+(detail?'<p class="muted">'+escapeHtml(detail)+'</p>':'')+'<div class="delete-confirm-actions"><button type="button" class="btn btn-light" data-modal-cancel>បោះបង់</button><button type="button" class="btn btn-danger" data-modal-confirm>បញ្ជាក់</button></div></div>';
 return new Promise(resolve=>{
  const onClose=()=>{modal.removeEventListener('close',onClose);resolve(false)};
  modal.addEventListener('close',onClose,{once:true});
  modal.querySelector('[data-modal-cancel]').addEventListener('click',()=>modal.close(),{once:true});
  modal.querySelector('[data-modal-confirm]').addEventListener('click',()=>{modal.removeEventListener('close',onClose);modal.close();resolve(true)},{once:true});
  if(!modal.open)modal.showModal();
  syncTransactionModalViewport();
 });
}
function showDeleteConfirmation(item){
 const modal=ensureTransactionModal();
 modal.dataset.menuScope='transactions';
 modal.dataset.receiptImageDialog='false';
 modal.dataset.fixedTop='';
 modal.dataset.mobileCenter='true';
 modal.querySelector('#transactionModalBody').innerHTML='<div class="delete-confirm-content"><p>តើអ្នកប្រាកដថាចង់លុបប្រតិបត្តិការនេះមែនទេ?</p><p class="muted">'+escapeHtml(item.category||'')+' · '+escapeHtml(item.transaction_date||'')+' · '+money(item.amount)+'</p><div class="delete-confirm-actions"><button type="button" class="btn btn-light" data-modal-cancel>បោះបង់</button><button type="button" class="btn btn-danger" data-modal-delete>បញ្ជាក់លុប</button></div></div>';
 modal.querySelector('#transactionModalTitle').textContent='បញ្ជាក់ការលុប';
 return new Promise(resolve=>{
  const onClose=()=>{modal.removeEventListener('close',onClose);resolve(false)};
  modal.addEventListener('close',onClose,{once:true});
  modal.querySelector('[data-modal-cancel]').addEventListener('click',()=>{modal.close()},{once:true});
  modal.querySelector('[data-modal-delete]').addEventListener('click',()=>{modal.removeEventListener('close',onClose);modal.close();resolve(true)},{once:true});
  if(!modal.open)modal.showModal();
 // Match Edit/Copy: measure only after the dialog has completed layout.
 requestAnimationFrame(()=>requestAnimationFrame(syncTransactionModalViewport));
 });
}
function startDuplicateTransaction(id){const item=allTransactions.find(x=>x.id===id);if(!item)return;editingTransactionId=null;$('type').value=item.transaction_type;renderCategoryOptions();$('category').value=item.category;$('amount').value=item.amount;$('date').value=localDate(new Date());$('description').value=item.description||'';$('transactionForm').querySelector('button[type="submit"]').textContent='＋ រក្សាទុកប្រតិបត្តិការថ្មី';$('cancelEditBtn').classList.remove('hidden');setMessage('formMessage','បានចម្លងព័ត៌មានរួចរាល់។ សូមពិនិត្យព័ត៌មាន មុនចុចរក្សាទុក។');openTransactionModal('ចម្លងប្រតិបត្តិការ')}
function startEditTransaction(id){const item=allTransactions.find(x=>x.id===id);if(!item)return;editingTransactionId=id;$('type').value=item.transaction_type;renderCategoryOptions();$('category').value=item.category;$('amount').value=item.amount;$('date').value=item.transaction_date||localDate(new Date());$('description').value=item.description||'';$('transactionForm').querySelector('button[type="submit"]').textContent='រក្សាទុកការកែប្រែ';$('cancelEditBtn').classList.remove('hidden');setMessage('formMessage','កំពុងកែប្រែប្រតិបត្តិការ...');openTransactionModal('កែប្រែប្រតិបត្តិការ')}
function resetTransactionForm(){editingTransactionId=null;$('transactionForm').reset();$('type').value='expense';$('date').value=localDate(new Date());renderCategoryOptions();$('transactionForm').querySelector('button[type="submit"]').textContent='＋ រក្សាទុកទិន្នន័យ';$('cancelEditBtn').classList.add('hidden');setMessage('formMessage','');clearReceiptScanner()}
const transactionSearchInput=$('transactionSearch');
if(transactionSearchInput){
 // Prevent Chrome from treating this search box as a saved email/login field.
 transactionSearchInput.setAttribute('name','transaction-query');
 transactionSearchInput.setAttribute('autocomplete','new-password');
 transactionSearchInput.setAttribute('autocorrect','off');
 transactionSearchInput.setAttribute('autocapitalize','off');
 transactionSearchInput.setAttribute('spellcheck','false');
 transactionSearchInput.value='';
}

// Keep the document at the same vertical position when these mobile fields
// receive focus. Mobile browsers may scroll the whole page while opening
// the on-screen keyboard; remember the pre-focus position and restore it.
const mobileFocusPositionIds=['transactionSearch','backupPassword','backupPasswordConfirm'];
let mobileFocusPositionLock=null;
const restoreMobileFocusPosition=()=>{
 const lock=mobileFocusPositionLock;
 if(!lock||document.activeElement!==lock.input||window.innerWidth>760)return;
 if(Math.abs(window.scrollY-lock.scrollY)>1){
  window.scrollTo({top:lock.scrollY,left:window.scrollX,behavior:'auto'});
 }
};
mobileFocusPositionIds.forEach(id=>{
 const input=$(id);
 if(!input)return;
 let pointerScrollY=null;
 input.addEventListener('pointerdown',()=>{pointerScrollY=window.scrollY},{passive:true});
 input.addEventListener('focus',()=>{
  if(window.innerWidth>760)return;
  mobileFocusPositionLock={input,scrollY:pointerScrollY??window.scrollY};
  pointerScrollY=null;
  requestAnimationFrame(restoreMobileFocusPosition);
  [60,180,360].forEach(delay=>setTimeout(restoreMobileFocusPosition,delay));
 });
 input.addEventListener('blur',()=>{
  setTimeout(()=>{
   if(mobileFocusPositionLock?.input===input&&document.activeElement!==input){
    mobileFocusPositionLock=null;
   }
  },0);
 });
});
if(window.visualViewport){
 window.visualViewport.addEventListener('resize',()=>requestAnimationFrame(restoreMobileFocusPosition),{passive:true});
 window.visualViewport.addEventListener('scroll',()=>requestAnimationFrame(restoreMobileFocusPosition),{passive:true});
}
window.addEventListener('pageshow',()=>{
 const input=$('transactionSearch');
 if(!input)return;
 input.value='';
 transactionPage=1;
 if(appVisible)renderDashboard();
});
['transactionSearch','transactionTypeFilter','transactionCategoryFilter','dateFromFilter','dateToFilter'].forEach(id=>$(id).addEventListener(id==='transactionSearch'?'input':'change',()=>{if(id==='transactionTypeFilter')renderCategoryOptions();if(id==='dateFromFilter'||id==='dateToFilter')transactionDateFilterActive=Boolean($('dateFromFilter').value||$('dateToFilter').value);transactionPage=1;renderDashboard()}));
$('transactionPagination').addEventListener('click',e=>{const button=e.target.closest('[data-page]');if(!button||button.disabled)return;transactionPage=Number(button.dataset.page)||1;renderDashboard()});
$('transactionRows').addEventListener('click',async e=>{const duplicate=e.target.closest('[data-duplicate]');if(duplicate){startDuplicateTransaction(duplicate.dataset.duplicate);return}const edit=e.target.closest('[data-edit]');if(edit){startEditTransaction(edit.dataset.edit);return}const b=e.target.closest('[data-delete]');if(!b)return;const item=allTransactions.find(x=>x.id===b.dataset.delete);if(!item)return;if(!await showDeleteConfirmation(item))return;try{const {error}=await db.from('transactions').delete().eq('id',item.id);if(error){showToast('មិនអាចលុបប្រតិបត្តិការបានទេ៖ '+error.message,true);return}showToast('បានលុបប្រតិបត្តិការដោយជោគជ័យ។');await loadTransactions()}catch(error){showToast('មានបញ្ហាក្នុងការលុបប្រតិបត្តិការ។',true)}});
function escapeHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
if(db){
 // Supabase emits INITIAL_SESSION after restoring the persisted session.
 // Defer UI/data work out of the auth callback to avoid holding the auth lock.
 db.auth.onAuthStateChange((event,session)=>{
  if(event==='PASSWORD_RECOVERY'){
   setTimeout(()=>{
    document.documentElement.classList.remove('auth-initializing');
    $('appPanel').classList.add('hidden');
    $('loginPanel').classList.remove('hidden');
    document.body.classList.remove('app-authenticated');
    showPasswordRecovery();
   },0);
   return;
  }
  if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='SIGNED_OUT'){
   setTimeout(()=>{
    if(session){
     const startup=showApp();
     document.documentElement.classList.remove('auth-initializing');
     void startup.catch(error=>{console.error('Family Finance startup failed:',error);showToast('មិនអាចផ្ទុកទិន្នន័យបានទេ។ សូមពិនិត្យការតភ្ជាប់។',true)});
    }else{
     document.documentElement.classList.remove('auth-initializing');
     if(event==='INITIAL_SESSION'||event==='SIGNED_OUT'){showLogin();restoreLoginForm()}
    }
   },0);
  }
 });
}else{
 document.documentElement.classList.remove('auth-initializing');
}


// Backup & Restore: browser-side JSON export/import for authenticated family data.
const BACKUP_VERSION = 3;
const BACKUP_REMINDER_SETTING_KEY = 'backup_reminder_last_success';
const BACKUP_REMINDER_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
let backupReminderLastSuccessAt = null;
let backupReminderTimer = null;
function formatBackupReminderDate(value){
 if(!value)return 'មិនទាន់មាន Backup';
 return new Intl.DateTimeFormat('km-KH',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Phnom_Penh'}).format(new Date(value));
}
function updateDataProtectionCenter(loadError=false){
 const status=$('dataProtectionBackupStatus');
 if(!status)return;
 const last=$('dataProtectionBackupLast');
 const encryption=$('dataProtectionEncryptionStatus');
 const restore=$('dataProtectionRestoreStatus');
 const coverage=$('dataProtectionCoverage');
 if(loadError){
  status.textContent='មិនអាចផ្ទុកស្ថានភាពបានទេ';
  status.classList.remove('is-ready','is-due');
  status.classList.add('is-error');
  if(last)last.textContent='មិនអាចផ្ទុកបាន';
 }else{
  const hasBackup=Boolean(backupReminderLastSuccessAt);
  const dueAt=hasBackup?new Date(backupReminderLastSuccessAt).getTime()+BACKUP_REMINDER_INTERVAL_MS:0;
  const due=!hasBackup||Date.now()>=dueAt;
  status.textContent=due?(hasBackup?'ដល់ពេលត្រូវ Backup ហើយ':'មិនទាន់មានប្រវត្តិ Backup'):'Backup នៅទាន់ពេល';
  status.classList.toggle('is-due',due);
  status.classList.toggle('is-ready',!due);
  status.classList.remove('is-error');
  if(last)last.textContent=formatBackupReminderDate(backupReminderLastSuccessAt);
 }
 if(encryption)encryption.textContent=window.crypto?.subtle?'គាំទ្រ AES-256-GCM':'Browser មិនគាំទ្រការអ៊ិនគ្រីប';
 if(restore)restore.textContent='បង្កើត Backup មុនពេល Restore';
 if(coverage)coverage.textContent=Object.keys(BACKUP_TABLES).length+' តារាងទិន្នន័យ';
}
function updateBackupReminderPanel(){
 const status=$('backupReminderStatus'),last=$('backupReminderLast'),next=$('backupReminderNext');
 if(!status||!last||!next)return;
 last.textContent=formatBackupReminderDate(backupReminderLastSuccessAt);
 const dueAt=backupReminderLastSuccessAt?new Date(backupReminderLastSuccessAt).getTime()+BACKUP_REMINDER_INTERVAL_MS:0;
 const remaining=dueAt-Date.now();
 const due=remaining<=0;
 status.textContent=due?(backupReminderLastSuccessAt?'ដល់ពេលត្រូវ Backup ហើយ':'មិនទាន់មានប្រវត្តិ Backup · សូម Backup ឥឡូវនេះ'):'បានកំណត់រំលឹករៀងរាល់ 7 ថ្ងៃ';
 status.classList.toggle('due',due);
 next.textContent=due?'ត្រូវ Backup ឥឡូវនេះ':'នៅសល់ '+Math.ceil(remaining/86400000)+' ថ្ងៃ';
 updateDataProtectionCenter();
 if(backupReminderTimer)clearTimeout(backupReminderTimer);
 if(!due)backupReminderTimer=setTimeout(()=>{updateBackupReminderPanel();showBackupReminderNotification()},remaining);
}
function showBackupReminderNotification(){
 const status=$('backupReminderStatus');
 if(!status||!status.classList.contains('due'))return;
 const dueKey=backupReminderLastSuccessAt||'never';
 try{
  if(sessionStorage.getItem('family-finance-backup-reminder-shown')===dueKey)return;
  sessionStorage.setItem('family-finance-backup-reminder-shown',dueKey);
 }catch(error){}
 showToast('សូមកុំភ្លេច Backup ទិន្នន័យគ្រួសារ · ដល់ពេលរំលឹករៀងរាល់ 7 ថ្ងៃ។',true);
}
async function loadBackupReminderStatus(){
 if(!db)return;
 try{
  const {data,error}=await db.from('app_settings').select('setting_value').eq('setting_key',BACKUP_REMINDER_SETTING_KEY).maybeSingle();
  if(error)throw error;
  backupReminderLastSuccessAt=data?.setting_value?.last_success_at||null;
  updateBackupReminderPanel();
  showBackupReminderNotification();
 }catch(error){
  console.warn('Backup reminder status could not be loaded:',error);
  $('backupReminderStatus').textContent='មិនអាចផ្ទុកស្ថានភាព Backup បានទេ';
  $('backupReminderLast').textContent='មិនអាចផ្ទុកបាន';
  $('backupReminderNext').textContent='សូមព្យាយាមម្ដងទៀត';
  updateDataProtectionCenter(true);
 }
}
async function recordBackupReminderSuccess(){
 const timestamp=new Date().toISOString();
 backupReminderLastSuccessAt=timestamp;
 updateBackupReminderPanel();
 try{
  const {error}=await db.from('app_settings').upsert({setting_key:BACKUP_REMINDER_SETTING_KEY,setting_value:{last_success_at:timestamp}},{onConflict:'setting_key'});
  if(error)throw error;
  try{sessionStorage.removeItem('family-finance-backup-reminder-shown')}catch(storageError){}
  return true;
 }catch(error){
  console.warn('Backup reminder date could not be saved:',error);
  showToast('Backup បានបង្កើតរួច ប៉ុន្តែមិនអាចរក្សាទុកថ្ងៃរំលឹកបានទេ។',true);
  return false;
 }
}
const BACKUP_TABLES = {
 family_members: ['id','name','relationship','created_at'],
 categories: ['id','transaction_type','name','created_at'],
 savings_goals: ['id','title','target_amount','saved_amount','currency','target_date','created_at'],
 savings_goal_contributions: ['id','goal_id','amount','currency','source_type','source_transaction_id','expense_transaction_id','contribution_date','note','created_at'],
 app_settings: ['id','setting_key','setting_value','updated_at'],
 transactions: ['id','transaction_type','amount','currency','category','description','transaction_date','member_id','created_at']
};
let selectedBackupPayload = null;
let selectedEncryptedBackup = null;
let selectedBackupFileName = '';

const ENCRYPTED_BACKUP_FORMAT = 'family-finance-encrypted-backup';
const ENCRYPTED_BACKUP_VERSION = 1;
const BACKUP_KDF_ITERATIONS = 310000;
const backupTextEncoder = new TextEncoder();
const backupTextDecoder = new TextDecoder();

function backupBytesToBase64(bytes){
 let binary='';
 for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
 return btoa(binary);
}
function backupBase64ToBytes(value){
 const binary=atob(value);
 return Uint8Array.from(binary,char=>char.charCodeAt(0));
}
async function deriveBackupEncryptionKey(password,salt){
 if(!window.crypto?.subtle)throw new Error('កម្មវិធីរុករកនេះមិនគាំទ្រការអ៊ិនគ្រីប Backup ទេ។');
 const material=await window.crypto.subtle.importKey('raw',backupTextEncoder.encode(password),'PBKDF2',false,['deriveKey']);
 return window.crypto.subtle.deriveKey(
  {name:'PBKDF2',salt,iterations:BACKUP_KDF_ITERATIONS,hash:'SHA-256'},
  material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']
 );
}
async function encryptBackupPayload(payload,password){
 const salt=window.crypto.getRandomValues(new Uint8Array(16));
 const iv=window.crypto.getRandomValues(new Uint8Array(12));
 const key=await deriveBackupEncryptionKey(password,salt);
 const encrypted=await window.crypto.subtle.encrypt(
  {name:'AES-GCM',iv},key,backupTextEncoder.encode(JSON.stringify(payload))
 );
 return {
  app:'Family Finance',
  format:ENCRYPTED_BACKUP_FORMAT,
  version:ENCRYPTED_BACKUP_VERSION,
  cipher:'AES-GCM-256',
  kdf:'PBKDF2-SHA-256',
  iterations:BACKUP_KDF_ITERATIONS,
  salt:backupBytesToBase64(salt),
  iv:backupBytesToBase64(iv),
  ciphertext:backupBytesToBase64(new Uint8Array(encrypted))
 };
}
function validateEncryptedBackupEnvelope(envelope){
 if(!envelope||envelope.app!=='Family Finance'||envelope.format!==ENCRYPTED_BACKUP_FORMAT||
    envelope.version!==ENCRYPTED_BACKUP_VERSION||envelope.cipher!=='AES-GCM-256'||
    envelope.kdf!=='PBKDF2-SHA-256'||envelope.iterations!==BACKUP_KDF_ITERATIONS||
    typeof envelope.salt!=='string'||typeof envelope.iv!=='string'||typeof envelope.ciphertext!=='string'){
  throw new Error('ទម្រង់ឯកសារ Backup ដែលបានអ៊ិនគ្រីបមិនត្រឹមត្រូវ ឬមិនត្រូវបានគាំទ្រទេ។');
 }
 if(backupBase64ToBytes(envelope.salt).length!==16||backupBase64ToBytes(envelope.iv).length!==12||!envelope.ciphertext){
  throw new Error('ព័ត៌មានសុវត្ថិភាពក្នុងឯកសារ Backup មិនត្រឹមត្រូវទេ។');
 }
}
async function decryptBackupPayload(envelope,password){
 validateEncryptedBackupEnvelope(envelope);
 try{
  const salt=backupBase64ToBytes(envelope.salt),iv=backupBase64ToBytes(envelope.iv);
  const key=await deriveBackupEncryptionKey(password,salt);
  const decrypted=await window.crypto.subtle.decrypt(
   {name:'AES-GCM',iv},key,backupBase64ToBytes(envelope.ciphertext)
  );
  return JSON.parse(backupTextDecoder.decode(decrypted));
 }catch(error){
  if(error instanceof Error&&error.message.startsWith('កម្មវិធីរុករក'))throw error;
  throw new Error('Password មិនត្រឹមត្រូវ ឬឯកសារ Backup ខូច។');
 }
}

async function readAllBackupRows(table){
 const pageSize=500, rows=[];
 for(let offset=0;;offset+=pageSize){
  const {data,error}=await db.from(table).select('*').order('id',{ascending:true}).range(offset,offset+pageSize-1);
  if(error)throw new Error(table+': '+error.message);
  rows.push(...(data||[]));
  if(!data||data.length<pageSize)break;
 }
 return rows;
}
async function createBackupPayload(){
 const tables={};
 for(const table of Object.keys(BACKUP_TABLES))tables[table]=await readAllBackupRows(table);
 return {
  app:'Family Finance',
  format:'family-finance-backup',
  version:BACKUP_VERSION,
  exported_at:new Date().toISOString(),
  tables
 };
}
function downloadBackupPayload(payload,prefix='Family-Finance-Backup'){
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const link=document.createElement('a');
 const stamp=localDate(new Date())+'-'+new Date().toTimeString().slice(0,8).replace(/:/g,'');
 link.href=url;link.download=prefix+'-'+stamp+'.json';
 document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1500);
}
async function exportFullBackup(){
 if(!db){setMessage('backupMessage','សូមចូលគណនីគ្រួសារជាមុនសិន។',true);return}
 const password=$('backupPassword').value;
 const confirmation=$('backupPasswordConfirm').value;
 if(password||confirmation){
  if(password.length<8)return setMessage('backupMessage','Password សម្រាប់ Backup ត្រូវមានយ៉ាងតិច 8 តួអក្សរ។',true);
  if(password!==confirmation)return setMessage('backupMessage','Password ទាំងពីរមិនត្រូវគ្នាទេ។',true);
 }
 const button=$('backupNowBtn');button.disabled=true;setMessage('backupMessage','កំពុងប្រមូលទិន្នន័យគ្រួសារ...');
 try{
  const payload=await createBackupPayload();
  if(password){
   const encrypted=await encryptBackupPayload(payload,password);
   downloadBackupPayload(encrypted,'Family-Finance-Encrypted-Backup');
   setMessage('backupMessage','Backup បានជោគជ័យ! ទិន្នន័យ '+Object.values(payload.tables).reduce((sum,rows)=>sum+rows.length,0)+' កំណត់ត្រា ត្រូវបានអ៊ិនគ្រីប និងរក្សាទុកក្នុងឯកសារ។ សូមរក្សា Password ឱ្យមានសុវត្ថិភាព។');
  }else{
   downloadBackupPayload(payload);
   const total=Object.values(payload.tables).reduce((sum,rows)=>sum+rows.length,0);
   setMessage('backupMessage','Backup បានជោគជ័យ! រក្សាទុក '+total+' កំណត់ត្រា ក្នុងឯកសារ JSON មិនបានអ៊ិនគ្រីប។');
  }
  $('backupPassword').value='';$('backupPasswordConfirm').value='';
  await recordBackupReminderSuccess();
 }catch(error){setMessage('backupMessage','Backup មិនបានជោគជ័យ៖ '+error.message,true)}
 finally{button.disabled=false}
}
function migrateBackupPayload(payload){
 if(payload&&payload.format==='family-finance-backup'&&(payload.version===1||payload.version===2)&&payload.tables&&typeof payload.tables==='object'){
  payload.tables.savings_goal_contributions=Array.isArray(payload.tables.savings_goal_contributions)?payload.tables.savings_goal_contributions:[];
  payload.tables.savings_goal_contributions=payload.tables.savings_goal_contributions.map(row=>({...row,expense_transaction_id:row.expense_transaction_id??null}));
  payload.version=BACKUP_VERSION;
 }
 return payload;
}
function validateBackupPayload(payload){
 if(!payload||payload.format!=='family-finance-backup'||payload.app!=='Family Finance'||payload.version!==BACKUP_VERSION||!payload.tables||typeof payload.tables!=='object')throw new Error('ឯកសារនេះមិនមែនជា Family Finance Backup version ដែលគាំទ្រទេ។');
 for(const table of Object.keys(BACKUP_TABLES)){
  if(!Array.isArray(payload.tables[table]))throw new Error('ឯកសារមិនមានបញ្ជីទិន្នន័យ '+table+' ត្រឹមត្រូវទេ។');
  const fields=BACKUP_TABLES[table];
  payload.tables[table].forEach((row,index)=>{
   if(!row||typeof row!=='object'||Array.isArray(row))throw new Error('ទិន្នន័យ '+table+' លេខ '+(index+1)+' មិនត្រឹមត្រូវទេ។');
   if(!row.id)throw new Error('ទិន្នន័យ '+table+' លេខ '+(index+1)+' ខ្វះ ID។');
   for(const key of Object.keys(row))if(!fields.includes(key))throw new Error('ឯកសារមានវាលមិនស្គាល់ ('+table+'.'+key+')។');
  });
 }
}
function showBackupPreview(payload,fileName){
 const counts=Object.entries(BACKUP_TABLES).map(([table])=>'<li><span>'+escapeHtml(table)+'</span><strong>'+payload.tables[table].length+'</strong></li>').join('');
 $('restorePreview').innerHTML='<strong>ឯកសារ៖ '+escapeHtml(fileName)+'</strong><ul>'+counts+'</ul><p>បង្កើតនៅ៖ '+escapeHtml(payload.exported_at||'មិនបានបញ្ជាក់')+'</p><p class="muted">ទិន្នន័យនឹងត្រូវ Merge/Update តាម ID។ ទិន្នន័យបច្ចុប្បន្នដែលមិនមានក្នុងឯកសារនេះនឹងមិនត្រូវបានលុបទេ។</p>';
 $('restorePreview').classList.remove('hidden');
 $('restoreNowBtn').classList.remove('hidden');$('restoreNowBtn').disabled=false;
}
async function handleBackupFileChange(event){
 selectedBackupPayload=null;selectedEncryptedBackup=null;selectedBackupFileName='';
 $('restoreNowBtn').disabled=true;$('restoreNowBtn').classList.add('hidden');$('restorePreview').classList.add('hidden');
 $('restorePasswordPanel').classList.add('hidden');$('restorePassword').value='';
 const file=event.target.files?.[0];if(!file)return;
 if(file.size>25*1024*1024){setMessage('backupMessage','ឯកសារធំពេក (កំណត់អតិបរមា 25 MB)។',true);return}
 try{
  const parsed=JSON.parse(await file.text());
  if(parsed?.format===ENCRYPTED_BACKUP_FORMAT){
   validateEncryptedBackupEnvelope(parsed);
   selectedEncryptedBackup=parsed;selectedBackupFileName=file.name;
   $('restorePasswordPanel').classList.remove('hidden');
   $('restorePreview').innerHTML='<strong>ឯកសារ៖ '+escapeHtml(file.name)+'</strong><p>ឯកសារនេះត្រូវបានការពារដោយ Password។ សូមបញ្ចូល Password ដើម្បីដោះសោ និងពិនិត្យទិន្នន័យ។</p>';
   $('restorePreview').classList.remove('hidden');
   setMessage('backupMessage','បានរកឃើញ Backup ដែលបានអ៊ិនគ្រីប។ សូមបញ្ចូល Password រួចចុច ដោះសោ Backup។');
   return;
  }
  const payload=migrateBackupPayload(parsed);
  validateBackupPayload(payload);
  selectedBackupPayload=payload;showBackupPreview(payload,file.name);
  setMessage('backupMessage','បានអានឯកសារ Backup ដោយជោគជ័យ។ សូមពិនិត្យចំនួនទិន្នន័យមុន Restore។');
 }catch(error){setMessage('backupMessage','មិនអាចប្រើឯកសារនេះបានទេ៖ '+error.message,true)}
}
async function unlockEncryptedBackup(){
 if(!selectedEncryptedBackup)return;
 const password=$('restorePassword').value;
 if(password.length<8){setMessage('backupMessage','សូមបញ្ចូល Password យ៉ាងតិច 8 តួអក្សរ។',true);return}
 const button=$('restoreUnlockBtn');button.disabled=true;
 try{
  const payload=migrateBackupPayload(await decryptBackupPayload(selectedEncryptedBackup,password));
  validateBackupPayload(payload);
  selectedBackupPayload=payload;
  $('restorePasswordPanel').classList.add('hidden');$('restorePassword').value='';
  showBackupPreview(payload,selectedBackupFileName);
  setMessage('backupMessage','ដោះសោ និងផ្ទៀងផ្ទាត់ឯកសារ Backup បានជោគជ័យ។ សូមពិនិត្យទិន្នន័យមុន Restore។');
 }catch(error){setMessage('backupMessage','មិនអាចដោះសោ Backup បានទេ៖ '+error.message,true)}
 finally{button.disabled=false}
}
function backupRowsForRestore(table,rows){
 const fields=BACKUP_TABLES[table];
 return rows.map(row=>Object.fromEntries(fields.filter(key=>Object.prototype.hasOwnProperty.call(row,key)).map(key=>[key,row[key]])));
}
async function upsertBackupTable(table,rows){
 const batchSize=200;
 const conflict={
  family_members:'id',
  categories:'transaction_type,name',
  savings_goals:'id',
  savings_goal_contributions:'id',
  app_settings:'setting_key',
  transactions:'id'
 }[table];
 for(let i=0;i<rows.length;i+=batchSize){
  const batch=backupRowsForRestore(table,rows.slice(i,i+batchSize));
  const {error}=await db.from(table).upsert(batch,{onConflict:conflict});
  if(error)throw new Error(table+': '+error.message);
 }
}
function showRestorePopup(title,message,error=false){
 const modal=openCategoryModal(title,'<div class="delete-confirm-content"><p'+(error?' class="error"':'')+'>'+escapeHtml(message)+'</p><div class="delete-confirm-actions"><button type="button" class="btn btn-primary" data-restore-popup-close>យល់ព្រម</button></div></div>');
 modal.dataset.mobileCenter='true';
 modal.querySelector('[data-restore-popup-close]').addEventListener('click',()=>modal.close(),{once:true});
 return modal;
}
function confirmRestore(total){
 const modal=openCategoryModal('បញ្ជាក់ការស្ដារទិន្នន័យ (Restore)','<div class="delete-confirm-content"><p>តើអ្នកប្រាកដថាចង់ Restore '+total+' កំណត់ត្រាមែនទេ?</p><p class="muted">ប្រព័ន្ធនឹងទាញយក Backup ទិន្នន័យបច្ចុប្បន្នជាមុន។</p><div class="delete-confirm-actions"><button type="button" class="btn btn-light" data-restore-cancel>បោះបង់</button><button type="button" class="btn btn-primary" data-restore-confirm>បញ្ជាក់ Restore</button></div></div>');
 modal.dataset.mobileCenter='true';
 return new Promise(resolve=>{
  let settled=false;
  const finish=value=>{
   if(settled)return;
   settled=true;
   modal.close();
   resolve(value);
  };
  modal.addEventListener('close',()=>{if(!settled){settled=true;resolve(false)}},{once:true});
  modal.querySelector('[data-restore-cancel]').addEventListener('click',()=>finish(false),{once:true});
  modal.querySelector('[data-restore-confirm]').addEventListener('click',()=>finish(true),{once:true});
  syncTransactionModalViewport();
 });
}
async function restoreBackup(){
 if(!db||!selectedBackupPayload)return;
 validateBackupPayload(selectedBackupPayload);
 const total=Object.values(selectedBackupPayload.tables).reduce((sum,rows)=>sum+rows.length,0);
 if(!await confirmRestore(total))return;
 const button=$('restoreNowBtn');button.disabled=true;$('backupNowBtn').disabled=true;
 try{
  setMessage('backupMessage','កំពុងបង្កើត Backup ទិន្នន័យបច្ចុប្បន្ន មុន Restore...');
  const safetyCopy=await createBackupPayload();
  downloadBackupPayload(safetyCopy,'Family-Finance-Before-Restore');
  const order=['family_members','categories','savings_goals','app_settings','transactions','savings_goal_contributions'];
  for(const table of order){
   setMessage('backupMessage','កំពុង Restore '+table+'...');
   await upsertBackupTable(table,selectedBackupPayload.tables[table]);
  }
  await loadCategories();await loadTransactions();
  const successMessage='Restore បានជោគជ័យ! បានបញ្ចូល/ធ្វើបច្ចុប្បន្នភាព '+total+' កំណត់ត្រា។ សូមពិនិត្យទិន្នន័យក្នុង Dashboard។';
  setMessage('backupMessage',successMessage);
  showRestorePopup('Restore ជោគជ័យ',successMessage);
 }catch(error){
  const errorMessage='Restore មិនបានបញ្ចប់ទេ៖ '+error.message+'។ ទិន្នន័យដែលបានអនុវត្តមុនកំហុសអាចនៅមាន។ សូមពិនិត្យ ហើយសាកល្បងម្ដងទៀត។';
  setMessage('backupMessage',errorMessage,true);
  showRestorePopup('Restore មិនបានជោគជ័យ',errorMessage,true);
 }finally{$('backupNowBtn').disabled=false;button.disabled=false}
}
$('backupNowBtn').addEventListener('click',exportFullBackup);
$('restoreFile').addEventListener('change',handleBackupFileChange);
$('restoreUnlockBtn').addEventListener('click',unlockEncryptedBackup);
$('restoreNowBtn').addEventListener('click',restoreBackup);


// Debt Type 1: separate USD loan profiles and manually entered installment schedules.
let debtUsdLoans=[],debtUsdInstallments=[],debtUsdSelectedLoanId=null,debtUsdPage=1,debtUsdLastLoadedAt=0,debtUsdLoadingPromise=null;
const debtUsdInstallmentCache=new Map();
const DEBT_USD_FIXED_TOTAL_DUE=300.76;
const DEBT_USD_WING_FEE=1.50;
const debtUsdMoney=value=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)||0);
function debtUsdDateLabel(value){if(!value)return '—';const parts=String(value).slice(0,10).split('-').map(Number);if(parts.length!==3||!parts[0]||!parts[1]||!parts[2])return '—';const months=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];const khmerDigits=number=>String(number).replace(/[0-9]/g,d=>'០១២៣៤៥៦៧៨៩'[Number(d)]);return khmerDigits(String(parts[2]).padStart(2,'0'))+' '+months[parts[1]-1]+' '+khmerDigits(parts[0])}
async function loadDebtUsd(force=false){
 if(!db)return false;
 if(debtUsdLoadingPromise)return debtUsdLoadingPromise;
 if(!force&&debtUsdLastLoadedAt&&Date.now()-debtUsdLastLoadedAt<30000){renderDebtUsdLoans();if(debtUsdSelectedLoanId)await loadDebtUsdInstallments();return true}
 debtUsdLoadingPromise=(async()=>{
  try{
   const {data,error}=await db.from('debt_type_one_loans').select('id,person_name,phone_number,account_number,interest_rate,loan_term_months,principal_amount,currency,loan_date,loan_end_date,created_at,updated_at').order('loan_date',{ascending:false}).order('created_at',{ascending:false});
   if(error)throw error;
   debtUsdLoans=data||[];
   if(!debtUsdLoans.some(row=>row.id===debtUsdSelectedLoanId))debtUsdSelectedLoanId=debtUsdLoans[0]?.id||null;
   debtUsdLastLoadedAt=Date.now();renderDebtUsdLoans();
   if(debtUsdSelectedLoanId)await loadDebtUsdInstallments();else renderDebtUsdInstallments();
   return true;
  }catch(error){console.error('USD debt load failed:',error);$('debtUsdLoanRows').innerHTML='<p class="muted">មិនអាចផ្ទុកព័ត៌មានកម្ចីបានទេ៖ '+escapeHtml(error.message)+'</p>';return false}
 })();
 try{return await debtUsdLoadingPromise}finally{debtUsdLoadingPromise=null}
}
function renderDebtUsdLoans(){
 $('debtUsdLoanCount').textContent=debtUsdLoans.length+' កម្ចី';
 const picker=$('debtUsdLoanPicker');
 picker.innerHTML=debtUsdLoans.length?'<label class="debt-usd-picker-label">ជ្រើសរើសកម្ចី<select id="debtUsdLoanSelect" aria-label="ជ្រើសរើសព័ត៌មានកម្ចី">'+debtUsdLoans.map(loan=>'<option value="'+loan.id+'" '+(loan.id===debtUsdSelectedLoanId?'selected':'')+'>'+escapeHtml(loan.person_name)+' · '+debtUsdMoney(loan.principal_amount)+'</option>').join('')+'</select></label>':'';
 const loan=debtUsdLoans.find(row=>row.id===debtUsdSelectedLoanId);
 if(!loan){$('debtUsdLoanRows').innerHTML='<p class="muted">មិនទាន់មានព័ត៌មានកម្ចីទេ។ ចុច «បន្ថែមព័ត៌មានកម្ចី» ដើម្បីចាប់ផ្តើម។</p>';return}
 const fields=[['ឈ្មោះ',loan.person_name],['លេខទូរស័ព្ទ',loan.phone_number||'—'],['លេខគណនី',loan.account_number||'—'],['អត្រាការប្រាក់',String(loan.interest_rate)+'%'],['រយៈពេលខ្ចី (គិតជាខែ)',Number(loan.loan_term_months)+' ខែ'],['ចំនួនទឹកប្រាក់កម្ចី ($)',debtUsdMoney(loan.principal_amount)],['កាលបរិច្ឆេទកម្ចី (Date)',debtUsdDateLabel(loan.loan_date)],['កាលបរិច្ឆេទបញ្ចប់កម្ចី',debtUsdDateLabel(loan.loan_end_date)]];
 $('debtUsdLoanRows').innerHTML='<div class="debt-usd-profile-heading"><strong>ព័ត៌មានអ្នកខ្ចី និងព័ត៌មានកម្ចី</strong><div class="debt-usd-loan-actions"><button type="button" class="category-edit-btn debt-usd-action-edit" title="កែប្រែព័ត៌មានកម្ចី" data-debt-usd-edit="'+loan.id+'">✎ កែ</button><button type="button" class="category-delete-btn debt-usd-action-delete" title="លុបព័ត៌មានកម្ចី" data-debt-usd-delete="'+loan.id+'"><svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg> លុប</button></div></div><dl class="debt-usd-profile-grid">'+fields.map(([label,value])=>'<div class="debt-usd-profile-field"><dt>'+label+'</dt><dd>'+escapeHtml(value)+'</dd></div>').join('')+'</dl>';
}

async function loadDebtUsdInstallments(force=false){
 if(!debtUsdSelectedLoanId){debtUsdInstallments=[];renderDebtUsdInstallments();return}
 const cached=debtUsdInstallmentCache.get(debtUsdSelectedLoanId);
 if(!force&&cached&&Date.now()-cached.loadedAt<30000){debtUsdInstallments=cached.rows;renderDebtUsdInstallments();return}
 $('debtUsdInstallmentRows').innerHTML='<tr><td colspan="11" class="empty">កំពុងផ្ទុកតារាងបង់ប្រាក់...</td></tr>';
 const {data,error}=await db.from('debt_type_one_installments').select('id,loan_id,installment_number,payment_date,total_due,service_fee_due,interest_due,principal_due,principal_outstanding,payment_status,receipt_image_path,created_at,updated_at').eq('loan_id',debtUsdSelectedLoanId).order('payment_date',{ascending:false}).order('installment_number',{ascending:false});
 if(error){$('debtUsdInstallmentRows').innerHTML='<tr><td colspan="11" class="empty">មិនអាចផ្ទុកតារាងបង់ប្រាក់បានទេ៖ '+escapeHtml(error.message)+'</td></tr>';return}
 debtUsdInstallments=(data||[]).slice().sort((a,b)=>String(b.payment_date||'').localeCompare(String(a.payment_date||''))||(Number(b.installment_number)||0)-(Number(a.installment_number)||0));
 debtUsdInstallmentCache.set(debtUsdSelectedLoanId,{rows:debtUsdInstallments,loadedAt:Date.now()});
 // Create the fixed 72-month schedule only when this loan has no installment rows yet.
 // Dates are the 2nd day of each month from 02-04-2022 through 02-03-2028.
 if(debtUsdInstallments.length===0){
  const schedule=Array.from({length:72},(_,index)=>({
   loan_id:debtUsdSelectedLoanId,
   installment_number:index+1,
   payment_date:new Date(Date.UTC(2022,3+index,2)).toISOString().slice(0,10),
   total_due:DEBT_USD_FIXED_TOTAL_DUE,service_fee_due:0,interest_due:0,principal_due:0,principal_outstanding:0,payment_status:''
  }));
  const seeded=await db.from('debt_type_one_installments').insert(schedule).select('id,loan_id,installment_number,payment_date,total_due,service_fee_due,interest_due,principal_due,principal_outstanding,payment_status,receipt_image_path,created_at,updated_at');
  if(seeded.error){$('debtUsdInstallmentRows').innerHTML='<tr><td colspan="11" class="empty">មិនអាចបង្កើតកាលបរិច្ឆេទ ៧២ ខែបានទេ៖ '+escapeHtml(seeded.error.message)+'</td></tr>';return}
  debtUsdInstallments=(seeded.data||[]).slice().sort((a,b)=>String(b.payment_date||'').localeCompare(String(a.payment_date||''))||(Number(b.installment_number)||0)-(Number(a.installment_number)||0));
  debtUsdInstallmentCache.set(debtUsdSelectedLoanId,{rows:debtUsdInstallments,loadedAt:Date.now()});
 }
 // Preserve each installment's total exactly as stored in the repayment schedule.
 renderDebtUsdInstallments();
}
function renderDebtUsdSummary(){
 const installments=debtUsdSelectedLoanId?debtUsdInstallments:[];
 const successfulInstallments=installments.filter(row=>row.payment_status==='success');
 const totals={
  total_due:installments.reduce((sum,row)=>sum+(Number(row.total_due)||0),0),
  service_fee_due:successfulInstallments.reduce((sum,row)=>sum+(Number(row.service_fee_due)||0),0),
  interest_due:successfulInstallments.reduce((sum,row)=>sum+(Number(row.interest_due)||0),0),
  principal_due:successfulInstallments.reduce((sum,row)=>sum+(Number(row.principal_due)||0),0),
  wing_fee:successfulInstallments.length*DEBT_USD_WING_FEE
 };
 const successCount=successfulInstallments.length;
 const unassignedCount=installments.filter(row=>!row.payment_status).length;
 const paidTotal=successfulInstallments.reduce((sum,row)=>sum+(Number(row.total_due)||0),0);
 // Remaining scheduled payments are calculated from the actual total for each successful installment.
 const outstandingBalance=Math.max(0,totals.total_due-paidTotal);
 const cards=[
  ['រយៈពេលបង់គិតជាឆ្នាំ','6 ឆ្នាំ','duration'],
  ['ប្រាក់ត្រូវបង់សរុប',debtUsdMoney(totals.total_due),'total'],
  ['ប្រាក់ដែលបានបង់សរុប',debtUsdMoney(paidTotal),'paid'],
  ['ចំនួនខែមិនទាន់បង់',(72-successCount)+' ខែ','unpaid-months'],
  ['ថ្លៃសេវាត្រូវបង់សរុប',debtUsdMoney(totals.service_fee_due),''],
  ['ការប្រាក់ត្រូវបង់សរុប',debtUsdMoney(totals.interest_due),''],
  ['ប្រាក់ដើមត្រូវបង់សរុប',debtUsdMoney(totals.principal_due),''],
  ['សេវាវីងសរុប',debtUsdMoney(totals.wing_fee),''],
  ['ជោគជ័យសរុប',successCount+' លើក','success'],
  ['ស្ថានភាពមិនទាន់បង់សរុប',unassignedCount+' លើក',''],
  ['ប្រាក់ដើមនៅជំពាក់',debtUsdMoney(outstandingBalance),'outstanding'],
  ['ចំនួនទឹកប្រាក់ដើមកម្ចី',debtUsdMoney(11760),'principal']
 ];
 $('debtUsdSummaryGrid').innerHTML=cards.map(([label,value,type])=>'<article class="debt-usd-summary-item'+(type?' is-'+type:'')+'"><span>'+label+'</span><strong>'+value+'</strong></article>').join('');
}
function renderDebtUsdInstallments(){
 const loan=debtUsdLoans.find(row=>row.id===debtUsdSelectedLoanId);
 $('debtUsdSelectedLoan').textContent=loan?loan.person_name+' · '+debtUsdMoney(loan.principal_amount):'សូមជ្រើសរើសព័ត៌មានកម្ចីមួយ';
 $('debtUsdAddInstallmentBtn').disabled=!loan;
 renderDebtUsdSummary();
 const pageSize=10,pages=Math.max(1,Math.ceil(debtUsdInstallments.length/pageSize));debtUsdPage=Math.min(debtUsdPage,pages);
 const start=(debtUsdPage-1)*pageSize,rows=debtUsdInstallments.slice(start,start+pageSize);
 $('debtUsdInstallmentRows').innerHTML=rows.length?rows.map(row=>'<tr><td data-label="ល.រ">'+row.installment_number+'</td><td data-label="កាលបរិច្ឆេទ">'+debtUsdDateLabel(row.payment_date)+'</td><td data-label="ប្រាក់សរុបត្រូវបង់">'+debtUsdMoney(row.total_due)+'</td><td data-label="ថ្លៃសេវា">'+debtUsdMoney(row.service_fee_due)+'</td><td data-label="ការប្រាក់">'+debtUsdMoney(row.interest_due)+'</td><td data-label="ប្រាក់ដើម">'+debtUsdMoney(row.principal_due)+'</td><td data-label="សេវាវីង">'+debtUsdMoney(DEBT_USD_WING_FEE)+'</td><td data-label="ប្រាក់ដើមនៅជំពាក់">'+debtUsdMoney(row.principal_outstanding)+'</td><td data-label="ស្ថានភាព">'+(row.payment_status==='success'?'<span class="debt-usd-status success">ជោគជ័យ</span>':'<span class="debt-usd-status pending">មិនទាន់បានបង់</span>')+'</td><td data-label="សកម្មភាព" class="debt-actions category-table-actions">'+(row.payment_status==='success'?'<span class="debt-usd-status success">បានបង់រួចរាល់</span>':'<div class="category-actions"><button type="button" class="category-edit-btn" data-debt-usd-installment-edit="'+row.id+'"><svg class="debt-usd-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg><span>កែ</span></button><button type="button" class="category-delete-btn" data-debt-usd-installment-delete="'+row.id+'"><svg class="debt-usd-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg><span>លុប</span></button></div>')+'</td><td data-label="រូបភាពភ្ជាប់" class="debt-usd-receipt-cell"><button type="button" class="debt-usd-receipt-btn '+(row.receipt_image_path?'has-image':'needs-upload')+'" data-debt-usd-receipt="'+row.id+'">'+(row.receipt_image_path?'✓ បាន Upload':'＋ Upload')+'</button></td></tr>').join(''):'<tr><td colspan="11" class="empty">មិនទាន់មានជួរបង់ប្រាក់ទេ។ ចុច «បន្ថែមជួរបង់ប្រាក់» ដើម្បីបញ្ចូលដោយដៃ។</td></tr>';
 const pager=$('debtUsdInstallmentPagination');
 if(debtUsdInstallments.length>pageSize){const info='<span class="pagination-info">បង្ហាញ '+(start+1)+'–'+Math.min(start+pageSize,debtUsdInstallments.length)+' ក្នុង '+debtUsdInstallments.length+' ជួរ</span>';if(window.matchMedia('(max-width: 760px)').matches){pager.innerHTML=info+'<div class="pagination-controls debt-usd-compact-pagination"><button type="button" class="pagination-nav" data-debt-usd-page="'+(debtUsdPage-1)+'" '+(debtUsdPage===1?'disabled':'')+'>មុន</button><span class="debt-usd-page-indicator">ទំព័រ '+debtUsdPage+' / '+pages+'</span><button type="button" class="pagination-nav" data-debt-usd-page="'+(debtUsdPage+1)+'" '+(debtUsdPage===pages?'disabled':'')+'>បន្ទាប់</button></div>'}else{const buttons=Array.from({length:pages},(_,i)=>'<button type="button" class="pagination-page'+(i+1===debtUsdPage?' active':'')+'" data-debt-usd-page="'+(i+1)+'">'+(i+1)+'</button>').join('');pager.innerHTML=info+'<div class="pagination-controls"><button type="button" class="pagination-nav" data-debt-usd-page="'+(debtUsdPage-1)+'" '+(debtUsdPage===1?'disabled':'')+'>មុន</button>'+buttons+'<button type="button" class="pagination-nav" data-debt-usd-page="'+(debtUsdPage+1)+'" '+(debtUsdPage===pages?'disabled':'')+'>បន្ទាប់</button></div>'}}else pager.innerHTML='';
}
function openDebtUsdLoanForm(loan=null){
 const modal=openCategoryModal(loan?'កែប្រែព័ត៌មានកម្ចី USD':'បន្ថែមព័ត៌មានកម្ចី USD','<form id="debtUsdLoanForm" class="form-grid"><label class="full">ឈ្មោះ<input id="debtUsdName" maxlength="120" required value="'+escapeHtml(loan?.person_name||'')+'"></label><label>លេខទូរស័ព្ទ<input id="debtUsdPhone" type="tel" maxlength="40" value="'+escapeHtml(loan?.phone_number||'')+'"></label><label>លេខគណនី<input id="debtUsdAccount" maxlength="80" value="'+escapeHtml(loan?.account_number||'')+'"></label><label>អត្រាការប្រាក់ (%)<span class="debt-usd-number-field"><input id="debtUsdRate" type="number" min="0" max="100" step="0.0001" required value="'+escapeHtml(loan?.interest_rate??'')+'"></span></label><label>រយៈពេលកម្ចី (ខែ)<input id="debtUsdTerm" type="number" value="72" readonly aria-readonly="true"></label><label>ចំនួនប្រាក់កម្ចី ($)<span class="debt-usd-number-field"><input id="debtUsdPrincipal" type="number" min="0.01" step="0.01" required value="'+escapeHtml(loan?.principal_amount??'')+'"></span></label><label>កាលបរិច្ឆេទកម្ចី<input id="debtUsdDate" type="date" required value="'+escapeHtml(loan?.loan_date||localDate(new Date()))+'"></label><label>កាលបរិច្ឆេទបញ្ចប់កម្ចី<input id="debtUsdEndDate" type="date" value="'+escapeHtml(loan?.loan_end_date||'')+'"></label><p class="muted full">រូបិយប័ណ្ណ USD ($) ដាច់ដោយឡែកពីទិន្នន័យ KHR។</p><div class="full delete-confirm-actions"><button type="submit" class="btn btn-primary">រក្សាទុក</button></div><p id="debtUsdLoanMessage" class="message full" role="status"></p></form>',{lockDismiss:true});
 const form=modal.querySelector('#debtUsdLoanForm');
 form.addEventListener('submit',async event=>{event.preventDefault();const rate=Number(form.querySelector('#debtUsdRate').value),term=Number(form.querySelector('#debtUsdTerm').value),amount=Number(form.querySelector('#debtUsdPrincipal').value);
  if(!Number.isFinite(rate)||rate<0||rate>100||!Number.isFinite(amount)||amount<=0){setMessage('debtUsdLoanMessage','សូមពិនិត្យអត្រាការប្រាក់ និងចំនួនប្រាក់កម្ចី។',true);return}
  const payload={person_name:form.querySelector('#debtUsdName').value.trim(),phone_number:form.querySelector('#debtUsdPhone').value.trim()||null,account_number:form.querySelector('#debtUsdAccount').value.trim()||null,interest_rate:rate,loan_term_months:72,principal_amount:amount,currency:'USD',loan_date:form.querySelector('#debtUsdDate').value,loan_end_date:form.querySelector('#debtUsdEndDate').value||null};
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{const result=loan?await db.from('debt_type_one_loans').update(payload).eq('id',loan.id):await db.from('debt_type_one_loans').insert(payload).select('id').single();if(result.error)throw result.error;modal.close();showToast(loan?'បានកែប្រែព័ត៌មានកម្ចី USD រួចរាល់។':'បានបន្ថែមព័ត៌មានកម្ចី USD រួចរាល់។');debtUsdLastLoadedAt=0;if(!loan&&result.data?.id)debtUsdSelectedLoanId=result.data.id;await loadDebtUsd(true)}
  catch(error){setMessage('debtUsdLoanMessage','មិនអាចរក្សាទុកព័ត៌មានកម្ចីបានទេ៖ '+error.message,true);submit.disabled=false}
 });
}
const DEBT_USD_RECEIPT_BUCKET='car-loan-receipts';
const debtUsdReceiptSignedUrlCache=new Map();
const debtUsdReceiptPreloadPromises=new Map();
async function preloadDebtUsdReceiptImage(path){
 if(!path)return '';
 const cached=debtUsdReceiptSignedUrlCache.get(path);
 if(cached&&cached.expiresAt>Date.now())return cached.url;
 if(debtUsdReceiptPreloadPromises.has(path))return debtUsdReceiptPreloadPromises.get(path);
 const request=(async()=>{
  const signed=await db.storage.from(DEBT_USD_RECEIPT_BUCKET).createSignedUrl(path,3600);
  if(signed.error)throw signed.error;
  const imageUrl=signed.data?.signedUrl||'';
  if(!imageUrl)throw new Error('មិនទទួលបាន URL រូបភាពទេ។');
  debtUsdReceiptSignedUrlCache.set(path,{url:imageUrl,expiresAt:Date.now()+50*60*1000});
  return imageUrl;
 })();
 debtUsdReceiptPreloadPromises.set(path,request);
 try{return await request}
 finally{debtUsdReceiptPreloadPromises.delete(path)}
}
async function openDebtUsdReceiptModal(row){
 const preview=row.receipt_image_path
  ?'<div class="debt-usd-receipt-preview muted" id="debtUsdReceiptPreviewLoading">កំពុងផ្ទុករូបភាព...</div>'
  :'<div class="debt-usd-receipt-preview muted" id="debtUsdReceiptPreviewEmpty">មិនទាន់មានរូបភាពភ្ជាប់ទេ។</div>';
 const modal=openCategoryModal('រូបភាពភ្ជាប់ — ការបង់ប្រាក់ #'+row.installment_number,'<form id="debtUsdReceiptForm" class="form-grid"><p class="muted full">អាច Upload រូបភាពបាន ១ សន្លឹក ទោះស្ថានភាពមិនទាន់បានបង់ក៏ដោយ។ ប្រភេទ JPEG, PNG ឬ WebP មិនលើស 5 MB។</p><div class="full">'+preview+'</div><label class="full">ជ្រើសរើសរូបភាព<input id="debtUsdReceiptFile" type="file" accept="image/jpeg,image/png,image/webp"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-receipt-cancel>បិទ</button>'+(row.receipt_image_path?'<button type="button" class="btn btn-danger debt-usd-receipt-delete-btn" id="debtUsdReceiptDeleteBtn">លុបរូបភាព</button>':'')+'<button type="submit" class="btn btn-primary">រក្សាទុករូបភាព</button></div><p id="debtUsdReceiptMessage" class="message full" role="status"></p></form>',{lockDismiss:true});
 modal.dataset.receiptImageDialog='true';
 const repositionReceiptModal=()=>{
  if(!modal.open||window.innerWidth>760)return;
  modal.dataset.fixedTop='';
  requestAnimationFrame(syncTransactionModalViewport);
 };
 const form=modal.querySelector('#debtUsdReceiptForm'),fileInput=form.querySelector('#debtUsdReceiptFile');
 form.querySelector('[data-receipt-cancel]').addEventListener('click',()=>modal.close());
 fileInput.addEventListener('change',()=>{
  const file=fileInput.files?.[0];if(!file)return;
  const localUrl=URL.createObjectURL(file);
  const existingImage=form.querySelector('#debtUsdReceiptPreview');
  const placeholder=form.querySelector('#debtUsdReceiptPreviewLoading, #debtUsdReceiptPreviewEmpty');
  if(existingImage){existingImage.src=localUrl;existingImage.addEventListener('load',repositionReceiptModal,{once:true})}
  else if(placeholder){placeholder.outerHTML='<div class="debt-usd-receipt-preview"><img id="debtUsdReceiptPreview" src="'+localUrl+'" alt="រូបភាពដែលបានជ្រើសរើស"></div>';const image=form.querySelector('#debtUsdReceiptPreview');if(image)image.addEventListener('load',repositionReceiptModal,{once:true})}
 });
 if(row.receipt_image_path){
  void (async()=>{
   try{
    const imageUrl=await preloadDebtUsdReceiptImage(row.receipt_image_path);
    if(!modal.isConnected||fileInput.files?.length)return;
    const loading=form.querySelector('#debtUsdReceiptPreviewLoading');
    if(!loading)return;
    loading.outerHTML='<div class="debt-usd-receipt-preview"><img id="debtUsdReceiptPreview" src="'+escapeHtml(imageUrl)+'" alt="រូបភាពបង្កាន់ដៃបង់ប្រាក់" decoding="async" loading="eager" fetchpriority="high"><a href="'+escapeHtml(imageUrl)+'" target="_blank" rel="noopener">បើករូបភាពទំហំធំ</a></div>';
    const image=form.querySelector('#debtUsdReceiptPreview');
    if(image){image.addEventListener('load',repositionReceiptModal,{once:true});image.addEventListener('error',()=>setMessage('debtUsdReceiptMessage','មិនអាចផ្ទុករូបភាពបានទេ។ សូមពិនិត្យការតភ្ជាប់អ៊ីនធឺណិត។',true),{once:true});if(image.complete&&image.naturalWidth)repositionReceiptModal()}
   }catch(error){
    const loading=form.querySelector('#debtUsdReceiptPreviewLoading');
    if(loading)loading.textContent='មិនអាចផ្ទុករូបភាពបានទេ។';
    if(modal.isConnected)setMessage('debtUsdReceiptMessage','មិនអាចបើករូបភាពបានទេ៖ '+error.message,true);
   }
  })();
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const file=fileInput.files?.[0];
  if(!file){setMessage('debtUsdReceiptMessage','សូមជ្រើសរើសរូបភាពជាមុនសិន។',true);return}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024){setMessage('debtUsdReceiptMessage','សូមជ្រើសរើស JPEG, PNG ឬ WebP ដែលមានទំហំមិនលើស 5 MB។',true);return}
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{
   setMessage('debtUsdReceiptMessage','កំពុងបង្រួមរូបភាព ដើម្បីឱ្យបើកបានលឿន...');
   const imageUrl=URL.createObjectURL(file);
   let optimizedFile;
   try{
    const image=new Image();
    const imageLoaded=new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('មិនអាចអានរូបភាពនេះបានទេ។'))});
    image.src=imageUrl;
    await imageLoaded;
    const maxDimension=1800,scale=Math.min(1,maxDimension/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    const context=canvas.getContext('2d');
    if(!context)throw new Error('កម្មវិធីមិនអាចបង្រួមរូបភាពបានទេ។');
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const toWebp=quality=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('មិនអាចបង្កើតរូបភាព WebP បានទេ។')),'image/webp',quality));
    let optimizedBlob=await toWebp(0.84);
    if(optimizedBlob.size>1800*1024)optimizedBlob=await toWebp(0.76);
    optimizedFile=new File([optimizedBlob],'receipt.webp',{type:'image/webp',lastModified:Date.now()});
   }finally{URL.revokeObjectURL(imageUrl)}
   const path=row.loan_id+'/'+row.id+'/receipt-'+Date.now()+'.webp';
   const uploaded=await db.storage.from(DEBT_USD_RECEIPT_BUCKET).upload(path,optimizedFile,{upsert:false,contentType:'image/webp',cacheControl:'31536000'});
   if(uploaded.error)throw uploaded.error;
   const updated=await db.from('debt_type_one_installments').update({receipt_image_path:path}).eq('id',row.id);
   if(updated.error){await db.storage.from(DEBT_USD_RECEIPT_BUCKET).remove([path]);throw updated.error}
   if(row.receipt_image_path&&row.receipt_image_path!==path){
    debtUsdReceiptSignedUrlCache.delete(row.receipt_image_path);
    const removed=await db.storage.from(DEBT_USD_RECEIPT_BUCKET).remove([row.receipt_image_path]);
    if(removed.error)console.warn('Previous CAR LOAN receipt cleanup failed:',removed.error);
   }
   modal.close();showToast('បានរក្សាទុករូបភាពបង្កាន់ដៃរួចរាល់។');await loadDebtUsdInstallments(true);
  }catch(error){setMessage('debtUsdReceiptMessage','មិនអាច Upload រូបភាពបានទេ៖ '+error.message,true);submit.disabled=false}
 });
 const deleteButton=form.querySelector('#debtUsdReceiptDeleteBtn');
 if(deleteButton)deleteButton.addEventListener('click',async()=>{
  if(!await showSimpleConfirmation('បញ្ជាក់ការលុបរូបភាព','តើអ្នកប្រាកដថាចង់លុបរូបភាពបង្កាន់ដៃនេះមែនទេ?'))return;
  deleteButton.disabled=true;
  try{
   const removed=await db.storage.from(DEBT_USD_RECEIPT_BUCKET).remove([row.receipt_image_path]);
   if(removed.error)throw removed.error;
   debtUsdReceiptSignedUrlCache.delete(row.receipt_image_path);
   const updated=await db.from('debt_type_one_installments').update({receipt_image_path:null}).eq('id',row.id);
   if(updated.error)throw updated.error;
   modal.close();showToast('បានលុបរូបភាពភ្ជាប់រួចរាល់។');await loadDebtUsdInstallments(true);
  }catch(error){setMessage('debtUsdReceiptMessage','មិនអាចលុបរូបភាពបានទេ៖ '+error.message,true);deleteButton.disabled=false}
 });
}
async function sendLoanPaymentSuccessNotification(loanType,installmentId){
 try{
  const {data,error}=await db.functions.invoke('send-loan-payment-success-notification',{body:{loanType,installmentId}});
  if(error)throw error;
  if(data?.deliveryStatus==='sent'||data?.deliveryStatus==='partial'||data?.alreadyProcessed){
   if(!data?.alreadyProcessed)showToast('បានផ្ញើ PAYMENT SUCCESS NOTIFICATION រួចរាល់។');
   return true;
  }
  if(data?.deliveryStatus==='no_devices'){
   showToast('បានរក្សាទុកស្ថានភាពជោគជ័យ ប៉ុន្តែមិនមានឧបករណ៍ទទួល Notification ទេ។',true);
   return false;
  }
  showToast('បានរក្សាទុកស្ថានភាពជោគជ័យ ប៉ុន្តែការផ្ញើ Notification មិនជោគជ័យទេ។',true);
  return false;
 }catch(error){
  console.error('Loan payment success notification failed:',error);
  showToast('បានរក្សាទុកស្ថានភាពជោគជ័យ ប៉ុន្តែមិនអាចផ្ញើ Notification បានទេ។',true);
  return false;
 }
}
function openDebtUsdInstallmentForm(row=null){
 if(!debtUsdSelectedLoanId)return;
 const nextNumber=row?.installment_number??(Math.max(0,...debtUsdInstallments.map(item=>Number(item.installment_number)||0))+1);
 const modal=openCategoryModal(row?'កែប្រែជួរបង់ប្រាក់ USD':'បន្ថែមជួរបង់ប្រាក់ USD','<form id="debtUsdInstallmentForm" class="form-grid"><label>លេខរៀង<span class="debt-usd-number-field"><input id="debtUsdInstallmentNumber" type="number" min="1" step="1" required value="'+nextNumber+'"></span></label><label>កាលបរិច្ឆេទបង់ប្រាក់<input id="debtUsdPaymentDate" type="date" required value="'+escapeHtml(row?.payment_date||localDate(new Date()))+'"></label><label>ប្រាក់សរុបត្រូវបង់ ($)<span class="debt-usd-number-field"><input id="debtUsdTotalDue" type="number" min="0" step="0.01" required value="'+escapeHtml(row?.total_due??DEBT_USD_FIXED_TOTAL_DUE)+'"></span></label><label>ថ្លៃសេវាត្រូវបង់ ($)<span class="debt-usd-number-field"><input id="debtUsdServiceFee" type="number" min="0" step="0.01" required value="'+escapeHtml(row?.service_fee_due??'')+'"></span></label><label>ការប្រាក់ត្រូវបង់ ($)<span class="debt-usd-number-field"><input id="debtUsdInterest" type="number" min="0" step="0.01" required value="'+escapeHtml(row?.interest_due??'')+'"></span></label><label>ប្រាក់ដើមត្រូវបង់ ($)<span class="debt-usd-number-field"><input id="debtUsdPrincipalDue" type="number" min="0" step="0.01" required value="'+escapeHtml(row?.principal_due??'')+'"></span></label><label>ប្រាក់ដើមនៅជំពាក់ ($)<span class="debt-usd-number-field"><input id="debtUsdOutstanding" type="number" min="0" step="0.01" required value="'+escapeHtml(row?.principal_outstanding??'')+'"></span></label><label>ស្ថានភាព<select id="debtUsdPaymentStatus"><option value="" '+(!row?.payment_status?'selected':'')+'>មិនទាន់កំណត់</option><option value="pending" '+(row?.payment_status==='pending'?'selected':'')+'>មិនទាន់បានបង់</option><option value="success" '+(row?.payment_status==='success'?'selected':'')+'>ជោគជ័យ</option></select></label><p class="muted full">សូមបញ្ចូលចំនួនទឹកប្រាក់តាមកាលវិភាគបង់ប្រាក់។ អ្នកអាចទុកស្ថានភាពទទេ ហើយបំពេញនៅពេលក្រោយ។</p><div class="full delete-confirm-actions"><button type="submit" class="btn btn-primary">រក្សាទុក</button></div><p id="debtUsdInstallmentMessage" class="message full" role="status"></p></form>',{lockDismiss:true});
 const form=modal.querySelector('#debtUsdInstallmentForm');
 form.addEventListener('submit',async event=>{event.preventDefault();const get=id=>Number(form.querySelector(id).value),number=get('#debtUsdInstallmentNumber'),values=['#debtUsdTotalDue','#debtUsdServiceFee','#debtUsdInterest','#debtUsdPrincipalDue','#debtUsdOutstanding'].map(get);
  if(!Number.isInteger(number)||number<1||values.some(value=>!Number.isFinite(value)||value<0)){setMessage('debtUsdInstallmentMessage','សូមបញ្ចូលលេខរៀង និងចំនួនទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ។',true);return}
  const payload={loan_id:debtUsdSelectedLoanId,installment_number:number,payment_date:form.querySelector('#debtUsdPaymentDate').value,total_due:values[0],service_fee_due:values[1],interest_due:values[2],principal_due:values[3],principal_outstanding:values[4],payment_status:form.querySelector('#debtUsdPaymentStatus').value};
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{const result=row?await db.from('debt_type_one_installments').update(payload).eq('id',row.id):await db.from('debt_type_one_installments').insert(payload).select('id').single();if(result.error)throw result.error;const installmentId=row?.id||result.data?.id;const becameSuccessful=payload.payment_status==='success'&&row?.payment_status!=='success';modal.close();showToast(row?'បានកែប្រែជួរបង់ប្រាក់រួចរាល់។':'បានបន្ថែមជួរបង់ប្រាក់រួចរាល់។');if(becameSuccessful&&installmentId)await sendLoanPaymentSuccessNotification('car',installmentId);await loadDebtUsdInstallments()}
  catch(error){setMessage('debtUsdInstallmentMessage','មិនអាចរក្សាទុកជួរបង់ប្រាក់បានទេ៖ '+error.message,true);submit.disabled=false}
 });
}
document.addEventListener('click',event=>{const clear=event.target.closest('.debt-usd-clear-btn');if(!clear)return;const input=document.getElementById(clear.dataset.clearTarget);if(input){input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus({preventScroll:true})}});
$('debtUsdNewLoanBtn').addEventListener('click',()=>openDebtUsdLoanForm());
$('debtUsdLoanPicker').addEventListener('change',async event=>{if(event.target.id!=='debtUsdLoanSelect')return;debtUsdSelectedLoanId=event.target.value;renderDebtUsdLoans();await loadDebtUsdInstallments()});
$('debtUsdLoanRows').addEventListener('click',async event=>{
 const select=event.target.closest('[data-debt-usd-select]'),edit=event.target.closest('[data-debt-usd-edit]'),remove=event.target.closest('[data-debt-usd-delete]');
 if(select){debtUsdSelectedLoanId=select.dataset.debtUsdSelect;renderDebtUsdLoans();await loadDebtUsdInstallments();return}
 const id=edit?.dataset.debtUsdEdit||remove?.dataset.debtUsdDelete;if(!id)return;const loan=debtUsdLoans.find(item=>item.id===id);if(!loan)return;
 if(edit){openDebtUsdLoanForm(loan);return}
 if(!await showSimpleConfirmation('បញ្ជាក់ការលុបព័ត៌មានកម្ចី','តើអ្នកប្រាកដថាចង់លុបកម្ចីរបស់ '+loan.person_name+' មែនទេ?','ការលុបនេះនឹងលុបជួរបង់ប្រាក់របស់កម្ចីនេះទាំងអស់ផងដែរ។'))return;
 const {error}=await db.from('debt_type_one_loans').delete().eq('id',id);if(error){showToast('មិនអាចលុបព័ត៌មានកម្ចីបានទេ៖ '+error.message,true);return}if(debtUsdSelectedLoanId===id)debtUsdSelectedLoanId=null;debtUsdLastLoadedAt=0;showToast('បានលុបព័ត៌មានកម្ចីរួចរាល់។');await loadDebtUsd(true);
});
$('debtUsdAddInstallmentBtn').addEventListener('click',()=>openDebtUsdInstallmentForm());
const debtUsdInstallmentTable=$('debtUsdInstallmentRows');
const startDebtUsdReceiptPreload=button=>{
 const row=debtUsdInstallments.find(item=>item.id===button?.dataset.debtUsdReceipt);
 if(row?.receipt_image_path)void preloadDebtUsdReceiptImage(row.receipt_image_path).catch(()=>{});
};
debtUsdInstallmentTable.addEventListener('pointerover',event=>{
 const button=event.target.closest('[data-debt-usd-receipt]');
 if(!button||button.contains(event.relatedTarget))return;
 startDebtUsdReceiptPreload(button);
});
debtUsdInstallmentTable.addEventListener('pointerdown',event=>{
 const button=event.target.closest('[data-debt-usd-receipt]');
 if(button)startDebtUsdReceiptPreload(button);
},{passive:true});
debtUsdInstallmentTable.addEventListener('focusin',event=>{
 const button=event.target.closest('[data-debt-usd-receipt]');
 if(button)startDebtUsdReceiptPreload(button);
});
$('debtUsdInstallmentRows').addEventListener('click',async event=>{
 const receipt=event.target.closest('[data-debt-usd-receipt]');
 if(receipt){const row=debtUsdInstallments.find(item=>item.id===receipt.dataset.debtUsdReceipt);if(row)await openDebtUsdReceiptModal(row);return}
 const edit=event.target.closest('[data-debt-usd-installment-edit]'),remove=event.target.closest('[data-debt-usd-installment-delete]'),id=edit?.dataset.debtUsdInstallmentEdit||remove?.dataset.debtUsdInstallmentDelete;if(!id)return;
 const row=debtUsdInstallments.find(item=>item.id===id);if(!row)return;if(edit){openDebtUsdInstallmentForm(row);return}
 if(!await showSimpleConfirmation('បញ្ជាក់ការលុបជួរបង់ប្រាក់','តើអ្នកប្រាកដថាចង់លុបជួរបង់ប្រាក់លេខ '+row.installment_number+' មែនទេ?'))return;
 if(row.receipt_image_path){const removed=await db.storage.from(DEBT_USD_RECEIPT_BUCKET).remove([row.receipt_image_path]);if(removed.error){showToast('មិនអាចលុបរូបភាពបង្កាន់ដៃបានទេ៖ '+removed.error.message,true);return}}
 const {error}=await db.from('debt_type_one_installments').delete().eq('id',id);if(error){showToast('មិនអាចលុបជួរបង់ប្រាក់បានទេ៖ '+error.message,true);return}showToast('បានលុបជួរបង់ប្រាក់រួចរាល់។');await loadDebtUsdInstallments(true);
});
$('debtUsdInstallmentPagination').addEventListener('click',event=>{const button=event.target.closest('[data-debt-usd-page]');if(!button||button.disabled)return;const page=Number(button.dataset.debtUsdPage);if(Number.isInteger(page)&&page>=1){debtUsdPage=page;renderDebtUsdInstallments()}});
window.addEventListener('family-finance:viewchange',event=>{if(event.detail==='debtManagementView'){void loadDebtUsd().then(()=>loadFamilyLoans())}});
window.addEventListener('resize',()=>{if(document.querySelector('#debtManagementView:not(.hidden)')){debtUsdPage=1;renderDebtUsdInstallments()}});



// FAMILY LOAN: independent KHR-only borrower profiles and manually entered repayment rows.
let familyLoans=[],familyLoanInstallments=[],familyLoanSelectedId=null,familyLoanLoadPromise=null;
const familyLoanMoney=value=>new Intl.NumberFormat('km-KH',{maximumFractionDigits:0}).format(Number(value)||0)+' ៛';
function familyLoanDateLabel(value){
 if(!value)return '—';
 const match=String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
 if(!match)return '—';
 const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
 const date=new Date(Date.UTC(year,month-1,day));
 if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return '—';
 const months=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
 const khmerDigits='០១២៣៤៥៦៧៨៩';
 const toKhmerDigits=text=>String(text).replace(/\d/g,digit=>khmerDigits[Number(digit)]);
 return toKhmerDigits(day)+' ខែ'+months[month-1]+' '+toKhmerDigits(year);
}
async function loadFamilyLoans(){
 if(!db)return false;
 if(familyLoanLoadPromise)return familyLoanLoadPromise;
 familyLoanLoadPromise=(async()=>{
  try{
   const {data,error}=await db.from('family_loans').select('id,person_name,phone_number,account_number,principal_amount,loan_term_months,loan_term_years,interest_rate,loan_date,loan_end_date,loan_identifier,currency,created_at').order('loan_date',{ascending:false}).order('created_at',{ascending:false});
   if(error)throw error;
   familyLoans=data||[];
   if(!familyLoans.some(item=>item.id===familyLoanSelectedId))familyLoanSelectedId=familyLoans[0]?.id||null;
   renderFamilyLoans();
   if(familyLoanSelectedId)await loadFamilyLoanInstallments();else{familyLoanInstallments=[];renderFamilyLoanInstallments()}
   return true;
  }catch(error){
   console.error('FAMILY LOAN load failed:',error);
   $('familyLoanDetails').innerHTML='<p class="muted">មិនអាចផ្ទុកព័ត៌មានកម្ចីបានទេ៖ '+escapeHtml(error.message)+'</p>';
   return false;
  }
 })();
 try{return await familyLoanLoadPromise}finally{familyLoanLoadPromise=null}
}
function renderFamilyLoans(){
 $('familyLoanCount').textContent=familyLoans.length+' កម្ចី';
 const select=$('familyLoanSelect');
 select.innerHTML=familyLoans.length?familyLoans.map(item=>'<option value="'+item.id+'" '+(item.id===familyLoanSelectedId?'selected':'')+'>'+escapeHtml(item.person_name)+' · '+familyLoanMoney(item.principal_amount)+'</option>').join(''):'<option value="">មិនទាន់មានកម្ចី</option>';
 const loan=familyLoans.find(item=>item.id===familyLoanSelectedId);
 if(!loan){$('familyLoanDetails').innerHTML='<p class="muted">មិនទាន់មានព័ត៌មានកម្ចីទេ។ ចុច «បន្ថែមព័ត៌មានកម្ចី» ដើម្បីចាប់ផ្តើម។</p>';return}
 const fields=[
  ['ឈ្មោះ',loan.person_name],['លេខទូរស័ព្ទ',loan.phone_number||'—'],['លេខគណនី',loan.account_number||'—'],
  ['ចំនួនទឹកប្រាក់កម្ចី',familyLoanMoney(loan.principal_amount)],['រយៈពេលខ្ចី (គិតជាខែ)',loan.loan_term_months+' ខែ'],
  ['រយៈពេលខ្ចី (គិតជាឆ្នាំ)',loan.loan_term_years+' ឆ្នាំ'],['អត្រាការប្រាក់',loan.interest_rate+'%'],
  ['កាលបរិច្ឆេទកម្ចី',familyLoanDateLabel(loan.loan_date)],['កាលបរិច្ឆេទបញ្ចប់កម្ចី',familyLoanDateLabel(loan.loan_end_date)],
  ['លេខសម្គាល់កម្ចី',loan.loan_identifier]
 ];
 $('familyLoanDetails').innerHTML='<div class="family-loan-profile-heading"><strong>ព័ត៌មានអ្នកខ្ចី</strong><div class="debt-usd-loan-actions"><button type="button" class="category-edit-btn debt-usd-action-edit" data-family-loan-edit="'+loan.id+'">✎ កែ</button><button type="button" class="category-delete-btn debt-usd-action-delete" data-family-loan-delete="'+loan.id+'"><svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg> លុប</button></div></div><dl class="family-loan-profile-grid">'+fields.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+escapeHtml(value)+'</dd></div>').join('')+'</dl>';
}
async function loadFamilyLoanInstallments(){
 if(!familyLoanSelectedId){familyLoanInstallments=[];renderFamilyLoanInstallments();return}
 $('familyLoanInstallmentRows').innerHTML='<tr><td colspan="7" class="empty">កំពុងផ្ទុកកាលវិភាគបង់ប្រាក់...</td></tr>';
 const {data,error}=await db.from('family_loan_installments').select('id,loan_id,installment_number,payment_date,principal_due,interest_due,payment_status').eq('loan_id',familyLoanSelectedId).order('installment_number',{ascending:true});
 if(error){$('familyLoanInstallmentRows').innerHTML='<tr><td colspan="7" class="empty">មិនអាចផ្ទុកតារាងបានទេ៖ '+escapeHtml(error.message)+'</td></tr>';return}
 familyLoanInstallments=data||[];renderFamilyLoanInstallments();
}
function renderFamilyLoanInstallments(){
 const loan=familyLoans.find(item=>item.id===familyLoanSelectedId);
 $('familyLoanSelected').textContent=loan?loan.person_name+' · '+familyLoanMoney(loan.principal_amount):'សូមជ្រើសរើសព័ត៌មានកម្ចីមួយ';
 $('familyLoanAddPaymentBtn').disabled=!loan;
 const successfulInstallments=familyLoanInstallments.filter(item=>item.payment_status==='success');
 const pendingInstallments=familyLoanInstallments.filter(item=>item.payment_status==='pending');
 const sumAmount=(rows,field)=>rows.reduce((total,item)=>total+(Number(item[field])||0),0);
 const totalDue=sumAmount(familyLoanInstallments,'principal_due')+sumAmount(familyLoanInstallments,'interest_due');
 const totalRepaid=sumAmount(successfulInstallments,'principal_due')+sumAmount(successfulInstallments,'interest_due');
 const successfulPrincipal=sumAmount(successfulInstallments,'principal_due');
 const successfulInterest=sumAmount(successfulInstallments,'interest_due');
 $('familyLoanSummary').innerHTML=[
  ['សរុបប្រាក់ត្រូវបង់',familyLoanMoney(totalDue)],
  ['ទឹកប្រាក់ទូទាត់សង',familyLoanMoney(totalRepaid)],
  ['ប្រាក់ដើមត្រូវបង់សរុប',familyLoanMoney(successfulPrincipal)],
  ['ការប្រាក់ត្រូវបង់សរុប',familyLoanMoney(successfulInterest)],
  ['ចំនួនជោគជ័យ',successfulInstallments.length+' លើក'],
  ['ស្ថានភាពមិនទាន់បង់',pendingInstallments.length+' លើក']
 ].map(([label,value])=>'<article><span>'+label+'</span><strong>'+value+'</strong></article>').join('');
 $('familyLoanInstallmentRows').innerHTML=familyLoanInstallments.length?familyLoanInstallments.map((row,index)=>'<tr>'+
  '<td data-label="ល.រ">'+(index+1)+'</td><td data-label="កាលបរិច្ឆេទបង់ប្រាក់">'+familyLoanDateLabel(row.payment_date)+'</td>'+
  '<td data-label="ប្រាក់ដើមត្រូវបង់">'+familyLoanMoney(row.principal_due)+'</td><td data-label="ការប្រាក់ត្រូវបង់">'+familyLoanMoney(row.interest_due)+'</td><td data-label="ប្រាក់សរុបត្រូវបង់">'+familyLoanMoney((Number(row.principal_due)||0)+(Number(row.interest_due)||0))+'</td>'+
  '<td data-label="ស្ថានភាព"><span class="debt-usd-status '+(row.payment_status==='success'?'success':'pending')+'">'+(row.payment_status==='success'?'ជោគជ័យ':'មិនទាន់បានបង់')+'</span></td>'+
  '<td data-label="សកម្មភាព" class="category-table-actions">'+(row.payment_status==='success'?'<span class="debt-usd-status success">បានបង់រួចរាល់</span>':'<div class="category-actions"><button type="button" class="category-edit-btn debt-usd-action-edit" data-family-installment-edit="'+row.id+'"><svg class="debt-usd-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg><span>កែ</span></button><button type="button" class="category-delete-btn debt-usd-action-delete" data-family-installment-delete="'+row.id+'"><svg class="debt-usd-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg><span>លុប</span></button></div>')+'</td></tr>').join(''):'<tr><td colspan="7" class="empty">មិនទាន់មានជួរបង់ប្រាក់ទេ។ ចុច «បន្ថែមជួរបង់ប្រាក់» ដើម្បីបញ្ចូល។</td></tr>';
}
function openFamilyLoanForm(loan=null){
 const modal=openCategoryModal(loan?'កែប្រែព័ត៌មាន FAMILY LOAN':'បន្ថែមព័ត៌មាន FAMILY LOAN','<form id="familyLoanForm" class="form-grid">'+
  '<label class="full">ឈ្មោះ<input id="familyLoanName" maxlength="120" required value="'+escapeHtml(loan?.person_name||'')+'"></label>'+
  '<label>លេខទូរស័ព្ទ<input id="familyLoanPhone" type="tel" maxlength="40" value="'+escapeHtml(loan?.phone_number||'')+'"></label>'+
  '<label>លេខគណនី<input id="familyLoanAccount" maxlength="80" value="'+escapeHtml(loan?.account_number||'')+'"></label>'+
  '<label>ចំនួនទឹកប្រាក់កម្ចី (៛)<input id="familyLoanAmount" type="number" min="1" step="1" required value="'+escapeHtml(loan?.principal_amount??'')+'"></label>'+
  '<label>រយៈពេលខ្ចី (គិតជាខែ)<input id="familyLoanMonths" type="number" min="1" max="600" step="1" required value="'+escapeHtml(loan?.loan_term_months??'')+'"></label>'+
  '<label>រយៈពេលខ្ចី (គិតជាឆ្នាំ)<input id="familyLoanYears" type="number" min="0.01" max="50" step="0.01" required value="'+escapeHtml(loan?.loan_term_years??'')+'"></label>'+
  '<label>អត្រាការប្រាក់ (%)<input id="familyLoanRate" type="number" min="0" max="100" step="0.0001" required value="'+escapeHtml(loan?.interest_rate??'0')+'"></label>'+
  '<label>កាលបរិច្ឆេទកម្ចី<input id="familyLoanDate" type="date" required value="'+escapeHtml(loan?.loan_date||localDate(new Date()))+'"></label>'+
  '<label>កាលបរិច្ឆេទបញ្ចប់កម្ចី<input id="familyLoanEndDate" type="date" required value="'+escapeHtml(loan?.loan_end_date||'')+'"></label>'+
  '<label class="full">លេខសម្គាល់កម្ចី<input id="familyLoanIdentifier" maxlength="100" required value="'+escapeHtml(loan?.loan_identifier||'')+'"></label>'+
  '<p class="muted full">រូបិយប័ណ្ណ FAMILY LOAN គឺរៀល (៛) ប៉ុណ្ណោះ។ រយៈពេលខែ និងឆ្នាំត្រូវបញ្ចូលដោយដៃ។</p>'+
  '<div class="full delete-confirm-actions"><button type="submit" class="btn btn-primary">រក្សាទុក</button></div><p id="familyLoanFormMessage" class="message full" role="status"></p></form>',{lockDismiss:true});
 const form=modal.querySelector('#familyLoanForm');
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const val=id=>form.querySelector('#'+id).value.trim();
  const amount=Number(val('familyLoanAmount')),months=Number(val('familyLoanMonths')),years=Number(val('familyLoanYears')),rate=Number(val('familyLoanRate'));
  if(!(amount>0)||!Number.isInteger(months)||months<1||months>600||!(years>0)||!Number.isFinite(rate)||rate<0||rate>100){setMessage('familyLoanFormMessage','សូមពិនិត្យចំនួនប្រាក់ រយៈពេល និងអត្រាការប្រាក់។',true);return}
  const payload={person_name:val('familyLoanName'),phone_number:val('familyLoanPhone')||null,account_number:val('familyLoanAccount')||null,principal_amount:amount,loan_term_months:months,loan_term_years:years,interest_rate:rate,loan_date:val('familyLoanDate'),loan_end_date:val('familyLoanEndDate'),loan_identifier:val('familyLoanIdentifier'),currency:'KHR'};
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{
   const result=loan?await db.from('family_loans').update(payload).eq('id',loan.id):await db.from('family_loans').insert(payload).select('id').single();
   if(result.error)throw result.error;
   modal.close();showToast(loan?'បានកែប្រែព័ត៌មាន FAMILY LOAN រួចរាល់។':'បានបន្ថែមព័ត៌មាន FAMILY LOAN រួចរាល់។');
   if(!loan&&result.data?.id)familyLoanSelectedId=result.data.id;
   await loadFamilyLoans();
  }catch(error){setMessage('familyLoanFormMessage','មិនអាចរក្សាទុកព័ត៌មានកម្ចីបានទេ៖ '+error.message,true);submit.disabled=false}
 });
}
function openFamilyInstallmentForm(row=null){
 if(!familyLoanSelectedId)return;
 const next=row?.installment_number??(Math.max(0,...familyLoanInstallments.map(item=>Number(item.installment_number)||0))+1);
 const modal=openCategoryModal(row?'កែប្រែជួរបង់ប្រាក់ FAMILY LOAN':'បន្ថែមជួរបង់ប្រាក់ FAMILY LOAN','<form id="familyLoanInstallmentForm" class="form-grid">'+
  '<label>លេខរៀង<input id="familyInstallmentNumber" type="number" min="1" step="1" required value="'+next+'"></label>'+
  '<label>កាលបរិច្ឆេទបង់ប្រាក់<input id="familyInstallmentDate" type="date" required value="'+escapeHtml(row?.payment_date||localDate(new Date()))+'"></label>'+
  '<label>ប្រាក់ដើមត្រូវបង់ (៛)<input id="familyInstallmentPrincipal" type="number" min="0" step="1" required value="'+escapeHtml(row?.principal_due??'0')+'"></label>'+
  '<label>ការប្រាក់ត្រូវបង់ (៛)<input id="familyInstallmentInterest" type="number" min="0" step="1" required value="'+escapeHtml(row?.interest_due??'0')+'"></label>'+
  '<label class="full">ស្ថានភាព<select id="familyInstallmentStatus"><option value="pending" '+(row?.payment_status!=='success'?'selected':'')+'>មិនទាន់បានបង់</option><option value="success" '+(row?.payment_status==='success'?'selected':'')+'>ជោគជ័យ</option></select></label>'+
  '<p class="muted full">បញ្ចូលចំនួនប្រាក់ដោយដៃ។ មិនទាន់មានការគណនាស្វ័យប្រវត្តិទេ។</p>'+
  '<div class="full delete-confirm-actions"><button type="submit" class="btn btn-primary">រក្សាទុក</button></div><p id="familyInstallmentMessage" class="message full" role="status"></p></form>',{lockDismiss:true});
 const form=modal.querySelector('#familyLoanInstallmentForm');
 form.addEventListener('submit',async event=>{
  event.preventDefault();const number=Number(form.querySelector('#familyInstallmentNumber').value),principal=Number(form.querySelector('#familyInstallmentPrincipal').value),interest=Number(form.querySelector('#familyInstallmentInterest').value);
  if(!Number.isInteger(number)||number<1||!Number.isFinite(principal)||principal<0||!Number.isFinite(interest)||interest<0){setMessage('familyInstallmentMessage','សូមបញ្ចូលលេខរៀង និងចំនួនទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ។',true);return}
  const payload={loan_id:familyLoanSelectedId,installment_number:number,payment_date:form.querySelector('#familyInstallmentDate').value,principal_due:principal,interest_due:interest,payment_status:form.querySelector('#familyInstallmentStatus').value};
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{const result=row?await db.from('family_loan_installments').update(payload).eq('id',row.id):await db.from('family_loan_installments').insert(payload).select('id').single();if(result.error)throw result.error;const installmentId=row?.id||result.data?.id;const becameSuccessful=payload.payment_status==='success'&&row?.payment_status!=='success';modal.close();showToast('បានរក្សាទុកជួរបង់ប្រាក់ FAMILY LOAN រួចរាល់។');if(becameSuccessful&&installmentId)await sendLoanPaymentSuccessNotification('family',installmentId);await loadFamilyLoanInstallments()}
  catch(error){setMessage('familyInstallmentMessage','មិនអាចរក្សាទុកជួរបង់ប្រាក់បានទេ៖ '+error.message,true);submit.disabled=false}
 });
}
$('familyLoanNewBtn').addEventListener('click',()=>openFamilyLoanForm());
$('familyLoanSelect').addEventListener('change',async event=>{familyLoanSelectedId=event.target.value||null;renderFamilyLoans();await loadFamilyLoanInstallments()});
$('familyLoanDetails').addEventListener('click',async event=>{
 const edit=event.target.closest('[data-family-loan-edit]'),remove=event.target.closest('[data-family-loan-delete]'),id=edit?.dataset.familyLoanEdit||remove?.dataset.familyLoanDelete;if(!id)return;
 const loan=familyLoans.find(item=>item.id===id);if(!loan)return;
 if(edit){openFamilyLoanForm(loan);return}
 if(!await showSimpleConfirmation('បញ្ជាក់ការលុប FAMILY LOAN','តើអ្នកប្រាកដថាចង់លុបកម្ចីរបស់ '+loan.person_name+' មែនទេ?','ការលុបនេះនឹងលុបកាលវិភាគបង់ប្រាក់របស់កម្ចីនេះទាំងអស់ផងដែរ។'))return;
 const {error}=await db.from('family_loans').delete().eq('id',id);if(error){showToast('មិនអាចលុបព័ត៌មានកម្ចីបានទេ៖ '+error.message,true);return}
 familyLoanSelectedId=null;showToast('បានលុបព័ត៌មាន FAMILY LOAN រួចរាល់។');await loadFamilyLoans();
});
$('familyLoanAddPaymentBtn').addEventListener('click',()=>openFamilyInstallmentForm());
$('familyLoanInstallmentRows').addEventListener('click',async event=>{
 const edit=event.target.closest('[data-family-installment-edit]'),remove=event.target.closest('[data-family-installment-delete]'),id=edit?.dataset.familyInstallmentEdit||remove?.dataset.familyInstallmentDelete;if(!id)return;
 const row=familyLoanInstallments.find(item=>item.id===id);if(!row)return;if(row.payment_status==='success'){showToast('កំណត់ត្រានេះបានបង់រួចរាល់ មិនអាចកែ ឬលុបបានទេ។',true);return}if(edit){openFamilyInstallmentForm(row);return}
 if(!await showSimpleConfirmation('បញ្ជាក់ការលុបជួរបង់ប្រាក់','តើអ្នកប្រាកដថាចង់លុបជួរបង់ប្រាក់លេខ '+row.installment_number+' មែនទេ?'))return;
 const {error}=await db.from('family_loan_installments').delete().eq('id',id);if(error){showToast('មិនអាចលុបជួរបង់ប្រាក់បានទេ៖ '+error.message,true);return}showToast('បានលុបជួរបង់ប្រាក់រួចរាល់។');await loadFamilyLoanInstallments();
});

// Savings Goals: manual deposits and allocations from existing INCOME transactions.
function savingsMoney(value,currency='KHR'){
 const amount=Number(value)||0;
 if(currency==='USD')return new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(amount);
 return new Intl.NumberFormat('km-KH',{maximumFractionDigits:0}).format(amount)+' ៛';
}
function savingsDateLabel(value){
 if(!value)return 'មិនទាន់កំណត់';
 return new Intl.DateTimeFormat('km-KH',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(value+'T00:00:00'));
}
async function loadSavingsGoals(){
 if(!db)return false;
 // If a fresh load is requested while a read is in flight (for example after a
 // savings mutation), queue one follow-up read so the UI cannot keep stale data.
 if(savingsGoalsLoadPromise){savingsGoalsReloadPending=true;return savingsGoalsLoadPromise}
 savingsGoalsLoadPromise=(async()=>{
  let loaded=false;
  do{
   savingsGoalsReloadPending=false;
   try{
    const [goalsResult,contributionsResult]=await Promise.all([
     db.from('savings_goals').select('id,title,target_amount,saved_amount,currency,target_date,created_at').order('created_at',{ascending:false}),
     db.from('savings_goal_contributions').select('id,goal_id,amount,currency,source_type,source_transaction_id,expense_transaction_id,contribution_date,note,created_at').order('contribution_date',{ascending:false}).order('created_at',{ascending:false})
    ]);
    if(goalsResult.error)throw goalsResult.error;
    if(contributionsResult.error)throw contributionsResult.error;
    savingsGoalsData=goalsResult.data||[];
    savingsGoalContributionsData=contributionsResult.data||[];
    renderSavingsGoals();
    renderChart('financeChart');
    renderChart('dashboardFinanceChart');
    if(document.querySelector('#dashboardView:not(.hidden)'))renderDashboard();
    if(document.querySelector('#summaryView:not(.hidden)'))renderSmartFinancialInsights();
    savingsGoalsLastLoadedAt=Date.now();
    loaded=true;
   }catch(error){
    console.error('Family Finance savings goals load failed:',error);
    $('savingsGoalsList').innerHTML='<p class="muted">មិនអាចផ្ទុកគោលដៅសន្សំបានទេ។ សូមពិនិត្យការភ្ជាប់ និងសិទ្ធិ Supabase។</p>';
    showToast('មានបញ្ហាក្នុងការផ្ទុកប្រតិបត្តិការសន្សំ៖ '+error.message,true);
    loaded=false;
    break;
   }
  }while(savingsGoalsReloadPending);
  return loaded;
 })();
 try{return await savingsGoalsLoadPromise}
 finally{savingsGoalsLoadPromise=null}
}
function renderSavingsGoals(){
 const completed=savingsGoalsData.filter(goal=>Number(goal.saved_amount)>=Number(goal.target_amount)&&Number(goal.target_amount)>0).length;
 $('savingsGoalsCount').textContent=String(savingsGoalsData.length);
 $('savingsGoalsCompleted').textContent=String(completed);
 $('savingsGoalsActive').textContent=String(savingsGoalsData.length-completed);
 if(!savingsGoalsData.length){
  $('savingsGoalsList').innerHTML='<div class="savings-goals-empty"><span aria-hidden="true">◎</span><strong>មិនទាន់មានគោលដៅសន្សំទេ</strong><p class="muted">បញ្ចូលព័ត៌មានខាងលើ ហើយចុច “រក្សាទុកគោលដៅ” ដើម្បីបង្កើតគោលដៅដំបូង។</p></div>';
  renderSavingsContributionHistory();
  return;
 }
 const rows=savingsGoalsData.map((goal,index)=>{
  const target=Number(goal.target_amount)||0, saved=Number(goal.saved_amount)||0;
  const remaining=Math.max(0,target-saved), done=target>0&&saved>=target;
  return '<tr>'+
   '<td data-label="ល.រ" class="transaction-number">'+(index+1)+'</td>'+
   '<td data-label="ឈ្មោះគោលដៅ" class="savings-goal-name">'+escapeHtml(goal.title)+'</td>'+
   '<td data-label="ចំនួនគោលដៅ" class="savings-goal-money">'+escapeHtml(savingsMoney(target,'KHR'))+'</td>'+
   '<td data-label="សន្សំបាន" class="savings-goal-money savings-goal-saved">'+escapeHtml(savingsMoney(saved,'KHR'))+'</td>'+
   '<td data-label="នៅសល់" class="savings-goal-money">'+escapeHtml(savingsMoney(remaining,'KHR'))+'</td>'+
   '<td data-label="កាលបរិច្ឆេទ">'+escapeHtml(savingsDateLabel(goal.target_date))+'</td>'+
   '<td data-label="ស្ថានភាព"><span class="savings-goal-table-status'+(done?' is-complete':'')+'">'+(done?'សម្រេចគោលដៅ':'កំពុងសន្សំ')+'</span></td>'+
   '<td data-label="សកម្មភាព" class="savings-goal-table-actions"><button type="button" class="btn btn-light" data-savings-edit="'+escapeHtml(goal.id)+'">កែប្រែ</button><button type="button" class="btn btn-light" data-savings-delete="'+escapeHtml(goal.id)+'">លុប</button></td>'+
  '</tr>';
 }).join('');
 $('savingsGoalsList').innerHTML='<table class="savings-goals-table"><thead><tr><th>ល.រ</th><th>ឈ្មោះគោលដៅ</th><th>ចំនួនគោលដៅ</th><th>សន្សំបាន</th><th>នៅសល់</th><th>កាលបរិច្ឆេទ</th><th>ស្ថានភាព</th><th>សកម្មភាព</th></tr></thead><tbody>'+rows+'</tbody></table>';
 renderSavingsContributionHistory();
}
function renderSavingsCalendar(entries){
 const grid=$('savingsContributionCalendarGrid');
 if(!grid)return;
 const [year,month]=savingsCalendarMonth.split('-').map(Number);
 const firstDay=new Date(year,month-1,1);
 const daysInMonth=new Date(year,month,0).getDate();
 const mondayOffset=(firstDay.getDay()+6)%7;
 const monthLabel=new Intl.DateTimeFormat('km-KH',{month:'long',year:'numeric'}).format(firstDay);
 $('savingsCalendarMonthLabel').textContent=monthLabel;
 const totalsByDate=new Map();
 entries.forEach(item=>{
  if(!item.date)return;
  const current=totalsByDate.get(item.date)||{amount:0,count:0};
  current.amount+=item.amount;current.count+=1;totalsByDate.set(item.date,current);
 });
 let cells='';
 for(let i=0;i<mondayOffset;i++)cells+='<span class="calendar-empty" aria-hidden="true"></span>';
 for(let day=1;day<=daysInMonth;day++){
  const date=savingsCalendarMonth+'-'+String(day).padStart(2,'0');
  const total=totalsByDate.get(date);
  const operationCount=total?String(total.count).replace(/[0-9]/g,d=>'០១២៣៤៥៦៧៨៩'[Number(d)])+' ប្រតិបត្តិការ':'';
  const selected=selectedSavingsDate===date;
  cells+='<button type="button" class="calendar-day savings-calendar-day'+(selected?' selected':'')+(total?' has-savings':'')+'" data-savings-calendar-date="'+date+'" aria-pressed="'+String(selected)+'" aria-label="'+date+(total?' '+operationCount:' មិនមានប្រតិបត្តិការ')+'">'+
   '<span class="calendar-day-number">'+day+'</span>'+
   (total?'<span class="calendar-day-count">'+escapeHtml(operationCount)+'</span>':'<span class="calendar-day-count">&nbsp;</span>')+
  '</button>';
 }
 grid.innerHTML=cells;
 const selectedTotal=selectedSavingsDate?totalsByDate.get(selectedSavingsDate):null;
 const selection=$('savingsCalendarSelectionMessage');
 if(selectedSavingsDate){
  const selectedCount=String(selectedTotal?.count||0).replace(/[0-9]/g,d=>'០១២៣៤៥៦៧៨៩'[Number(d)]);
  selection.textContent='ថ្ងៃ '+savingsDateLabel(selectedSavingsDate)+' · '+selectedCount+' ប្រតិបត្តិការ';
  $('savingsCalendarClearFilter').classList.remove('hidden');
 }else{
  selection.textContent='ចុចលើថ្ងៃណាមួយ ដើម្បីមើលចំនួនប្រតិបត្តិការនៅថ្ងៃនោះ។';
  $('savingsCalendarClearFilter').classList.add('hidden');
 }
}
function renderSavingsContributionHistory(){
 renderSavingsPeriodReport('savings');
 renderSavingsPeriodReport('dashboardSavings');
 const khrContributions=savingsGoalContributionsData.filter(item=>(item.currency||'KHR').toUpperCase()==='KHR');
 const totalSavedKHR=khrContributions.reduce((sum,item)=>sum+(Number(item.amount)||0),0);
 $('savingsTotalKHR').textContent=savingsMoney(totalSavedKHR,'KHR');
 const goalNames=new Map(savingsGoalsData.map(goal=>[goal.id,goal.title]));
 const entries=khrContributions.map(item=>({
  id:item.id,goalId:item.goal_id,date:item.contribution_date||'',createdAt:item.created_at,
  sortDate:item.created_at||item.contribution_date,
  title:goalNames.get(item.goal_id)||'សន្សំសម្រាប់គ្រួសារ',
  amount:Number(item.amount)||0,note:item.note||'—'
 })).sort((a,b)=>(Date.parse(b.sortDate||'')||0)-(Date.parse(a.sortDate||'')||0));
 renderSavingsCalendar(entries);
 const visibleEntries=selectedSavingsDate?entries.filter(item=>item.date===selectedSavingsDate):entries;
 const total=visibleEntries.length;
 $('savingsContributionCount').textContent=String(total).replace(/[0-9]/g,d=>'០១២៣៤៥៦៧៨៩'[Number(d)])+' ប្រតិបត្តិការ';
 const perPage=getResponsivePaginationPageSize();
 const pageCount=Math.ceil(total/perPage);
 savingsContributionPage=Math.max(1,Math.min(savingsContributionPage,Math.max(1,pageCount)));
 const startIndex=(savingsContributionPage-1)*perPage;
 const rows=visibleEntries.slice(startIndex,startIndex+perPage);
 $('savingsContributionRows').innerHTML=rows.length?rows.map((item,index)=>{
  const actions=
   '<button type="button" class="btn btn-light savings-action-edit" data-savings-edit-contribution="'+escapeHtml(item.id)+'" aria-label="កែប្រតិបត្តិការសន្សំ" title="កែប្រែ">✎ កែ</button>'+
   '<button type="button" class="btn btn-light savings-action-copy" data-savings-copy="'+escapeHtml(item.id)+'" aria-label="ចម្លងប្រតិបត្តិការសន្សំ" title="ចម្លងប្រតិបត្តិការ">⧉ ចម្លង</button>'+
   '<button type="button" class="btn btn-danger savings-action-delete" data-savings-delete-contribution="'+escapeHtml(item.id)+'" aria-label="លុបប្រតិបត្តិការសន្សំ" title="លុប"><svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg> លុប</button>';
  return '<tr class="savings-contribution-entry">'+
   '<td data-label="ល.រ" class="transaction-number">'+(startIndex+index+1)+'</td>'+
   '<td data-label="ប្រភេទ"><span class="savings-entry-type is-contribution">ដាក់ប្រាក់សន្សំ</span></td>'+
   '<td data-label="កាលបរិច្ឆេទ" class="transaction-date-time">'+escapeHtml(savingsDateLabel(item.date))+(formatRecentActivityTime(item.createdAt)?'<span class="muted transaction-time">'+escapeHtml(formatRecentActivityTime(item.createdAt))+'</span>':'')+'</td>'+
   '<td data-label="ឈ្មោះការសន្សំ">'+escapeHtml(item.title)+'</td>'+
   '<td data-label="ចំនួនប្រាក់សន្សំ (KHR)" class="savings-amount">'+escapeHtml(savingsMoney(item.amount,'KHR'))+'</td>'+
   '<td data-label="កំណត់ចំណាំ">'+escapeHtml(item.note)+'</td>'+
   '<td data-label="សកម្មភាព" class="savings-contribution-actions">'+actions+'</td>'+
  '</tr>';
 }).join(''):'<tr><td colspan="7" class="empty">'+(selectedSavingsDate?'មិនមានប្រតិបត្តិការសន្សំនៅថ្ងៃនេះទេ។':'មិនទាន់មានប្រតិបត្តិការដាក់ប្រាក់សន្សំទេ។ សូមបញ្ចូលព័ត៌មានក្នុង NEW SAVINGS PLAN ខាងលើ។')+'</td></tr>';
 if(!total){$('savingsContributionPagination').innerHTML='';return}
 const firstPage=Math.max(1,savingsContributionPage-2);
 const lastPage=Math.min(pageCount,firstPage+4);
 const pageButtons=[];
 for(let page=firstPage;page<=lastPage;page++){
  pageButtons.push('<button type="button" class="pagination-page'+(page===savingsContributionPage?' active':'')+'" data-savings-page="'+page+'" aria-label="ទំព័រ '+page+'" aria-current="'+(page===savingsContributionPage?'page':'false')+'">'+page+'</button>');
 }
 $('savingsContributionPagination').innerHTML=
  '<span class="pagination-info">បង្ហាញ '+(startIndex+1)+'–'+Math.min(startIndex+perPage,total)+' ក្នុង '+total+' កំណត់ត្រា</span>'+
  '<div class="pagination-controls"><button type="button" class="pagination-nav" data-savings-page="'+(savingsContributionPage-1)+'" '+(savingsContributionPage===1?'disabled':'')+'>មុន</button>'+
  pageButtons.join('')+
  '<button type="button" class="pagination-nav" data-savings-page="'+(savingsContributionPage+1)+'" '+(savingsContributionPage===pageCount?'disabled':'')+'>បន្ទាប់</button></div>';
}
function renderSavingsPeriodReport(instance='savings'){
 const ids=instance==='dashboardSavings'?{month:'dashboardSavingsReportMonthFilter',year:'dashboardSavingsReportYearFilter',total:'dashboardSavingsPeriodTotalKHR',count:'dashboardSavingsPeriodRecordCount',rows:'dashboardSavingsPeriodReportRows',pagination:'dashboardSavingsPeriodReportPagination'}:{month:'savingsReportMonthFilter',year:'savingsReportYearFilter',total:'savingsPeriodTotalKHR',count:'savingsPeriodRecordCount',rows:'savingsPeriodReportRows',pagination:'savingsPeriodReportPagination'};
 const monthFilter=$(ids.month),yearFilter=$(ids.year),rowsElement=$(ids.rows);
 if(!monthFilter||!yearFilter||!rowsElement)return;
 const now=new Date(),currentMonth=String(now.getMonth()+1).padStart(2,'0'),currentYear=String(now.getFullYear());
 if(monthFilter.dataset.initialized!=='true'){monthFilter.value=currentMonth;monthFilter.dataset.initialized='true'}
 const availableYears=[...new Set(savingsGoalContributionsData.map(item=>String(item.contribution_date||'').slice(0,4)).filter(year=>/^\d{4}$/.test(year)).concat(currentYear))].sort((a,b)=>Number(b)-Number(a));
 const selectedYear=yearFilter.dataset.initialized==='true'?yearFilter.value:currentYear;
 yearFilter.innerHTML='<option value="all">គ្រប់ឆ្នាំ</option>'+availableYears.map(year=>'<option value="'+year+'">'+year+'</option>').join('');
 yearFilter.value=availableYears.includes(selectedYear)?selectedYear:currentYear;yearFilter.dataset.initialized='true';
 const selectedMonth=monthFilter.value||'all',year=yearFilter.value||'all';
 const goalNames=new Map(savingsGoalsData.map(goal=>[goal.id,goal.title]));
 const entries=savingsGoalContributionsData.filter(item=>(item.currency||'KHR').toUpperCase()==='KHR').map(item=>({id:item.id,date:item.contribution_date||'',createdAt:item.created_at,sortDate:item.created_at||item.contribution_date,title:goalNames.get(item.goal_id)||'សន្សំសម្រាប់គ្រួសារ',amount:Number(item.amount)||0,note:item.note||'—'}))
  .filter(item=>(selectedMonth==='all'||item.date.slice(5,7)===selectedMonth)&&(year==='all'||item.date.slice(0,4)===year))
  .sort((a,b)=>(Date.parse(b.sortDate||'')||0)-(Date.parse(a.sortDate||'')||0));
 $(ids.total).textContent=savingsMoney(entries.reduce((sum,item)=>sum+item.amount,0),'KHR');$(ids.count).textContent=String(entries.length).replace(/[0-9]/g,d=>'០១២៣៤៥៦៧៨៩'[Number(d)])+' ប្រតិបត្តិការ';
 const perPage=getResponsivePaginationPageSize();
 const pageCount=Math.ceil(entries.length/perPage);
 savingsPeriodReportPages[instance]=Math.max(1,Math.min(savingsPeriodReportPages[instance],Math.max(1,pageCount)));
 const currentPage=savingsPeriodReportPages[instance],startIndex=(currentPage-1)*perPage;
 const pageEntries=entries.slice(startIndex,startIndex+perPage);
 rowsElement.innerHTML=pageEntries.length?pageEntries.map((item,index)=>'<tr class="savings-contribution-entry">'+
  '<td data-label="ល.រ" class="transaction-number">'+(startIndex+index+1)+'</td>'+
  '<td data-label="ប្រភេទ"><span class="savings-entry-type is-contribution">ដាក់ប្រាក់សន្សំ</span></td>'+
  '<td data-label="កាលបរិច្ឆេទ" class="transaction-date-time">'+escapeHtml(savingsDateLabel(item.date))+(formatRecentActivityTime(item.createdAt)?'<span class="muted transaction-time">'+escapeHtml(formatRecentActivityTime(item.createdAt))+'</span>':'')+'</td>'+
  '<td data-label="ឈ្មោះការសន្សំ">'+escapeHtml(item.title)+'</td>'+
  '<td data-label="ចំនួនប្រាក់សន្សំ (KHR)" class="savings-amount">'+escapeHtml(savingsMoney(item.amount,'KHR'))+'</td>'+
  '<td data-label="កំណត់ចំណាំ">'+escapeHtml(item.note)+'</td></tr>').join(''):'<tr><td colspan="6" class="empty">មិនមានប្រតិបត្តិការសន្សំក្នុងរយៈពេលដែលបានជ្រើសរើសទេ។</td></tr>';
 const pagination=$(ids.pagination);if(!pagination)return;if(!entries.length){pagination.innerHTML='';return}
 const firstPage=Math.max(1,currentPage-2),lastPage=Math.min(pageCount,firstPage+4),pageButtons=[];
 for(let page=firstPage;page<=lastPage;page++)pageButtons.push('<button type="button" class="pagination-page'+(page===currentPage?' active':'')+'" data-savings-report-page="'+page+'" aria-label="ទំព័រ '+page+'" aria-current="'+(page===currentPage?'page':'false')+'">'+page+'</button>');
 pagination.innerHTML='<span class="pagination-info">បង្ហាញ '+(startIndex+1)+'–'+Math.min(startIndex+perPage,entries.length)+' ក្នុង '+entries.length+' កំណត់ត្រា</span>'+
  '<div class="pagination-controls"><button type="button" class="pagination-nav" data-savings-report-page="'+(currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>មុន</button>'+pageButtons.join('')+
  '<button type="button" class="pagination-nav" data-savings-report-page="'+(currentPage+1)+'" '+(currentPage===pageCount?'disabled':'')+'>បន្ទាប់</button></div>';
}
function openSavingsGoalForm(goal=null,copy=false){
 editingSavingsGoalId=copy?null:(goal?.id||null);
 $('savingsGoalForm').reset();
 $('savingsGoalFormTitle').textContent=goal&&!copy?'កែប្រែគោលដៅសន្សំ':'បង្កើតគោលដៅសន្សំថ្មី';
 $('savingsGoalTitle').value=goal?.title||'គោលដៅសន្សំសម្រាប់គ្រួសារ';
 $('savingsGoalTarget').value=goal?.target_amount??'';
 $('savingsGoalCurrency').value=goal?.currency||'KHR';
 $('savingsGoalDate').value=goal?.target_date||localDate(new Date());

 $('savingsGoalFormPanel').classList.remove('hidden');
 $('savingsGoalFormPanel').scrollIntoView({behavior:'smooth',block:'start'});
 $('savingsGoalTitle').focus({preventScroll:true});
}
async function saveSavingsGoal(event){
 event.preventDefault();
 const title=$('savingsGoalTitle').value.trim(), amount=Number($('savingsGoalTarget').value);
 const contributionDate=$('savingsGoalDate').value||localDate(new Date());
 const note=$('savingsGoalNote')?.value.trim()||null;
 if(!title||!Number.isFinite(amount)||amount<=0){showToast('សូមបញ្ចូលឈ្មោះ និងចំនួនប្រាក់សន្សំឱ្យបានត្រឹមត្រូវ។',true);return;}
 const button=$('savingsGoalForm').querySelector('button[type="submit"]');button.disabled=true;
 let createdGoalId=null;
 try{
  // Reuse one technical container for deposits with the same title/currency.
  // This preserves contribution history and calculations without creating
  // another savings_goals row for every manual deposit.
  const technicalTargetAmount=999999999999.99;
  const {data:existingGoal,error:lookupError}=await db.from('savings_goals')
   .select('id')
   .eq('title',title)
   .eq('target_amount',technicalTargetAmount)
   .eq('currency','KHR')
   .order('created_at',{ascending:true})
   .limit(1)
   .maybeSingle();
  if(lookupError)throw lookupError;
  let goalId=existingGoal?.id||null;
  if(!goalId){
   const {data:goal,error:goalError}=await db.from('savings_goals').insert({
    title,target_amount:technicalTargetAmount,currency:'KHR',target_date:contributionDate
   }).select('id').single();
   if(goalError)throw goalError;
   createdGoalId=goal.id;
   goalId=goal.id;
  }
  const {error:contributionError}=await db.rpc('add_savings_goal_contribution',{
   p_goal_id:goalId,p_amount:amount,p_source_type:'manual',
   p_contribution_date:contributionDate,p_source_transaction_id:null,p_note:note
  });
  if(contributionError)throw contributionError;
  $('savingsGoalForm').reset();
  $('savingsGoalTitle').value='សន្សំសម្រាប់គ្រួសារ';
  $('savingsGoalCurrency').value='KHR';
  $('savingsGoalDate').value=localDate(new Date());
  if($('savingsGoalNote'))$('savingsGoalNote').value='';
 
  savingsContributionPage=1;
  await Promise.all([loadTransactions(),loadSavingsGoals()]);
  $('savingsTransactionsHeading').scrollIntoView({behavior:'smooth',block:'start'});
  showToast('បានដាក់ប្រាក់សន្សំ និងកត់ត្រាជាចំណាយដោយជោគជ័យ។');
 }catch(error){
  if(createdGoalId){
   const {error:cleanupError}=await db.from('savings_goals').delete().eq('id',createdGoalId);
   if(cleanupError)console.error('Could not clean up unused savings container:',cleanupError);
  }
  showToast('មិនអាចកត់ត្រាប្រាក់សន្សំបានទេ៖ '+error.message,true);
 }finally{button.disabled=false}
}
function availableIncomeForSavings(transactionId){
 const transaction=allTransactions.find(item=>item.id===transactionId&&item.transaction_type==='income');
 if(!transaction)return 0;
 const allocated=savingsGoalContributionsData.filter(item=>item.source_transaction_id===transactionId).reduce((sum,item)=>sum+(Number(item.amount)||0),0);
 return Math.max(0,(Number(transaction.amount)||0)-allocated);
}
function openSavingsContributionDialog(goalId,copyValues=null){
 const goal=savingsGoalsData.find(item=>item.id===goalId);if(!goal)return;
 const modal=ensureTransactionModal();modal.dataset.fixedTop='';
 const incomeTransactions=allTransactions.filter(item=>item.transaction_type==='income'&&item.currency===goal.currency&&availableIncomeForSavings(item.id)>0);
 const incomeOptions=incomeTransactions.map(item=>'<option value="'+escapeHtml(item.id)+'">'+escapeHtml(item.transaction_date)+' · '+escapeHtml(item.category)+' · នៅសល់ '+savingsMoney(availableIncomeForSavings(item.id),goal.currency)+'</option>').join('');
 modal.querySelector('#transactionModalTitle').textContent=copyValues?'ចម្លងការដាក់ប្រាក់សន្សំ៖ '+goal.title:'បន្ថែមប្រាក់សន្សំ៖ '+goal.title;
 modal.querySelector('#transactionModalBody').innerHTML=
  '<form id="savingsContributionForm" class="form-grid">'+
   '<p class="muted full">គោលដៅ៖ <strong>'+escapeHtml(goal.title)+'</strong> · នៅសល់ '+savingsMoney(Math.max(0,Number(goal.target_amount)-Number(goal.saved_amount)),goal.currency)+'</p>'+
   '<label class="full">របៀបបញ្ចូលប្រាក់<select id="savingsContributionSource"><option value="manual">បញ្ចូលប្រាក់ដោយដៃ</option><option value="income">យកពីប្រតិបត្តិការ INCOME</option></select></label>'+
   '<div id="savingsIncomeFields" class="full hidden"><label>ជ្រើសរើសប្រតិបត្តិការ INCOME<select id="savingsIncomeTransaction"><option value="">ជ្រើសរើសប្រតិបត្តិការ</option>'+incomeOptions+'</select></label><p id="savingsIncomeAvailable" class="muted">សូមជ្រើសរើសប្រតិបត្តិការ INCOME។</p></div>'+
   '<label class="full">ចំនួនទឹកប្រាក់ ('+(goal.currency==='USD'?'USD':'KHR')+')<input id="savingsContributionAmount" type="number" min="0.01" step="0.01" required placeholder="បញ្ចូលចំនួនទឹកប្រាក់"'+(copyValues?' value="'+escapeHtml(copyValues.amount)+'"':'')+'></label>'+
   '<label class="full">កាលបរិច្ឆេទ<input id="savingsContributionDate" type="date" value="'+escapeHtml(copyValues?.date||localDate(new Date()))+'" required></label>'+
   '<label class="full">កំណត់ចំណាំ (មិនចាំបាច់)<input id="savingsContributionNote" type="text" maxlength="200" placeholder="ព័ត៌មានបន្ថែម"'+(copyValues?' value="'+escapeHtml(copyValues.note)+'"':'')+'></label>'+
   '<div class="full delete-confirm-actions"><button type="button" class="btn btn-light" id="cancelSavingsContribution">បោះបង់</button><button type="submit" class="btn btn-primary">រក្សាទុកប្រាក់សន្សំ</button></div>'+
   '<p id="savingsContributionMessage" class="message full" role="status" aria-live="polite"></p>'+
  '</form>';
 const form=modal.querySelector('#savingsContributionForm'),source=form.querySelector('#savingsContributionSource'),incomeFields=form.querySelector('#savingsIncomeFields'),incomeSelect=form.querySelector('#savingsIncomeTransaction'),amountInput=form.querySelector('#savingsContributionAmount'),availableLabel=form.querySelector('#savingsIncomeAvailable');
 const syncSource=()=>{
  const fromIncome=source.value==='income';incomeFields.classList.toggle('hidden',!fromIncome);incomeSelect.required=fromIncome;amountInput.max='';
  if(fromIncome){const available=availableIncomeForSavings(incomeSelect.value);amountInput.max=String(available);availableLabel.textContent=incomeSelect.value?'អាចបែងចែកបានអតិបរមា៖ '+savingsMoney(available,goal.currency):'សូមជ្រើសរើសប្រតិបត្តិការ INCOME។'}
 };
 source.addEventListener('change',syncSource);incomeSelect.addEventListener('change',syncSource);
 form.querySelector('#cancelSavingsContribution').addEventListener('click',()=>modal.close());
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const amount=Number(amountInput.value),sourceType=source.value;
  if(!Number.isFinite(amount)||amount<=0){setMessage('savingsContributionMessage','សូមបញ្ចូលចំនួនទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ។',true);return}
  const transactionId=sourceType==='income'?incomeSelect.value:null;
  if(sourceType==='income'){if(!transactionId){setMessage('savingsContributionMessage','សូមជ្រើសរើសប្រតិបត្តិការ INCOME។',true);return}const available=availableIncomeForSavings(transactionId);if(amount>available){setMessage('savingsContributionMessage','ចំនួនប្រាក់លើសពីប្រាក់ចំណូលដែលនៅសល់សម្រាប់បែងចែក ('+savingsMoney(available,goal.currency)+')។',true);return}}
  const remaining=Math.max(0,Number(goal.target_amount)-Number(goal.saved_amount));
  if(amount>remaining){setMessage('savingsContributionMessage','ចំនួនប្រាក់លើសពីចំនួនដែលនៅសល់ដើម្បីសម្រេចគោលដៅ ('+savingsMoney(remaining,goal.currency)+')។',true);return}
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{
   const {error}=await db.rpc('add_savings_goal_contribution',{p_goal_id:goal.id,p_amount:amount,p_source_type:sourceType,p_contribution_date:form.querySelector('#savingsContributionDate').value,p_source_transaction_id:transactionId,p_note:form.querySelector('#savingsContributionNote').value.trim()||null});
   if(error)throw error;
   modal.close();showToast('បានសន្សំប្រាក់ និងកត់ត្រាជាចំណាយដោយជោគជ័យ។');savingsContributionPage=1;await Promise.all([loadTransactions(),loadSavingsGoals()]);
  }catch(error){setMessage('savingsContributionMessage','មិនអាចរក្សាទុកប្រាក់សន្សំបានទេ៖ '+error.message,true)}finally{submit.disabled=false}
 });
 syncSource();if(!modal.open)modal.showModal();syncTransactionModalViewport();
}
if(!$('savingsGoalTitle').value)$('savingsGoalTitle').value='សន្សំសម្រាប់គ្រួសារ';
if(!$('savingsGoalDate').value)$('savingsGoalDate').value=localDate(new Date());
$('newSavingsGoalBtn').addEventListener('click',()=>openSavingsGoalForm());
$('cancelSavingsGoalBtn').addEventListener('click',()=>{ $('savingsGoalForm').reset(); $('savingsGoalTitle').value='សន្សំសម្រាប់គ្រួសារ'; $('savingsGoalCurrency').value='KHR'; $('savingsGoalDate').value=localDate(new Date()); if($('savingsGoalNote'))$('savingsGoalNote').value=''; });
$('savingsGoalForm').addEventListener('submit',saveSavingsGoal);
$('savingsGoalsList').addEventListener('click',async event=>{
 const add=event.target.closest('[data-savings-add]');
 if(add){openSavingsContributionDialog(add.dataset.savingsAdd);return}
 const edit=event.target.closest('[data-savings-edit]');
 if(edit){const goal=savingsGoalsData.find(item=>item.id===edit.dataset.savingsEdit);if(goal)openSavingsGoalForm(goal);return}
 const remove=event.target.closest('[data-savings-delete]');
 if(remove){const goal=savingsGoalsData.find(item=>item.id===remove.dataset.savingsDelete);if(!goal)return;
  const confirmed=await showSimpleConfirmation('បញ្ជាក់ការលុបគោលដៅសន្សំ','តើអ្នកប្រាកដថាចង់លុបគោលដៅនេះ និងប្រវត្តិសន្សំរបស់វាមែនទេ?',goal.title);if(!confirmed)return;
  try{const {error}=await db.from('savings_goals').delete().eq('id',goal.id);if(error)throw error;showToast('បានលុបគោលដៅសន្សំដោយជោគជ័យ។');await loadSavingsGoals()}catch(error){showToast('មិនអាចលុបគោលដៅបានទេ៖ '+error.message,true)}
 }
});
$('savingsContributionRows').addEventListener('click',event=>{
 const copy=event.target.closest('[data-savings-copy]'),edit=event.target.closest('[data-savings-edit-contribution]'),remove=event.target.closest('[data-savings-delete-contribution]');
 const contributionId=copy?.dataset.savingsCopy||edit?.dataset.savingsEditContribution||remove?.dataset.savingsDeleteContribution;if(!contributionId)return;
 const contribution=savingsGoalContributionsData.find(item=>item.id===contributionId);if(!contribution)return;
 if(copy){openSavingsContributionDialog(contribution.goal_id,{amount:contribution.amount,date:contribution.contribution_date,note:contribution.note||''});return}
 if(edit){openSavingsContributionEditDialog(contribution);return}
 if(remove)openSavingsContributionDeleteDialog(contribution,remove);
});
function openSavingsContributionDeleteDialog(contribution,triggerButton){
 const modal=ensureTransactionModal();modal.dataset.fixedTop='';
 modal.querySelector('#transactionModalTitle').textContent='បញ្ជាក់ការលុបប្រតិបត្តិការសន្សំ';
 modal.querySelector('#transactionModalBody').innerHTML='<div class="delete-confirm-content"><p>តើអ្នកប្រាកដថាចង់លុបប្រតិបត្តិការសន្សំនេះមែនទេ?</p><p class="muted">ចំនួនសន្សំ និងចំណាយ SAVINGS ដែលភ្ជាប់នឹងត្រូវកែតម្រូវផងដែរ។</p><div class="delete-confirm-actions"><button type="button" class="btn btn-light" id="cancelDeleteSavingsContribution">បោះបង់</button><button type="button" class="btn btn-danger" id="confirmDeleteSavingsContribution">បញ្ជាក់លុប</button></div><p id="deleteSavingsContributionMessage" class="message" role="status" aria-live="polite"></p></div>';
 modal.querySelector('#cancelDeleteSavingsContribution').addEventListener('click',()=>modal.close());
 modal.querySelector('#confirmDeleteSavingsContribution').addEventListener('click',async event=>{
  const button=event.currentTarget;button.disabled=true;triggerButton.disabled=true;button.textContent='កំពុងលុប...';
  try{const {error}=await db.rpc('delete_savings_goal_contribution',{p_contribution_id:contribution.id});if(error)throw error;modal.close();showToast('បានលុបប្រតិបត្តិការសន្សំដោយជោគជ័យ។');await Promise.all([loadTransactions(),loadSavingsGoals()])}
  catch(error){setMessage('deleteSavingsContributionMessage','មិនអាចលុបប្រតិបត្តិការសន្សំបានទេ៖ '+error.message,true);button.disabled=false;triggerButton.disabled=false;button.textContent='បញ្ជាក់លុប'}
 });
 if(!modal.open)modal.showModal();syncTransactionModalViewport();
}
function openSavingsContributionEditDialog(contribution){
 const goal=savingsGoalsData.find(item=>item.id===contribution.goal_id);if(!goal)return;
 const modal=ensureTransactionModal();modal.dataset.fixedTop='';
 modal.querySelector('#transactionModalTitle').textContent='កែប្រតិបត្តិការសន្សំ';
 modal.querySelector('#transactionModalBody').innerHTML='<form id="savingsContributionEditForm" class="form-grid"><p class="muted full">ឈ្មោះការសន្សំ៖ <strong>'+escapeHtml(goal.title)+'</strong></p><label class="full">ចំនួនទឹកប្រាក់ ('+(goal.currency==='USD'?'USD':'KHR')+')<input id="editSavingsContributionAmount" type="number" min="0.01" step="0.01" required value="'+escapeHtml(contribution.amount)+'"></label><label class="full">កាលបរិច្ឆេទ<input id="editSavingsContributionDate" type="date" required value="'+escapeHtml(contribution.contribution_date||localDate(new Date()))+'"></label><label class="full">កំណត់ចំណាំ (មិនចាំបាច់)<input id="editSavingsContributionNote" type="text" maxlength="200" value="'+escapeHtml(contribution.note||'')+'"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" id="cancelEditSavingsContribution">បោះបង់</button><button type="submit" class="btn btn-primary">រក្សាទុកការកែប្រែ</button></div><p id="editSavingsContributionMessage" class="message full" role="status" aria-live="polite"></p></form>';
 const form=modal.querySelector('#savingsContributionEditForm');
 form.querySelector('#cancelEditSavingsContribution').addEventListener('click',()=>modal.close());
 form.addEventListener('submit',async event=>{
  event.preventDefault();const amount=Number(form.querySelector('#editSavingsContributionAmount').value);
  if(!Number.isFinite(amount)||amount<=0){setMessage('editSavingsContributionMessage','សូមបញ្ចូលចំនួនទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ។',true);return}
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;
  try{const {error}=await db.rpc('update_savings_goal_contribution',{p_contribution_id:contribution.id,p_amount:amount,p_contribution_date:form.querySelector('#editSavingsContributionDate').value,p_note:form.querySelector('#editSavingsContributionNote').value.trim()||null});if(error)throw error;modal.close();showToast('បានកែប្រែប្រតិបត្តិការសន្សំដោយជោគជ័យ។');await Promise.all([loadTransactions(),loadSavingsGoals()])}
  catch(error){setMessage('editSavingsContributionMessage','មិនអាចកែប្រែបានទេ៖ '+error.message,true)}finally{submit.disabled=false}
 });
 if(!modal.open)modal.showModal();syncTransactionModalViewport();
}
function bindSavingsPeriodReport(instance,ids){
 $(ids.month).addEventListener('change',()=>{savingsPeriodReportPages[instance]=1;renderSavingsPeriodReport(instance)});
 $(ids.year).addEventListener('change',()=>{savingsPeriodReportPages[instance]=1;renderSavingsPeriodReport(instance)});
 $(ids.pagination).addEventListener('click',event=>{
  const button=event.target.closest('[data-savings-report-page]');if(!button||button.disabled)return;
  savingsPeriodReportPages[instance]=Number(button.dataset.savingsReportPage)||1;renderSavingsPeriodReport(instance);
 });
}
bindSavingsPeriodReport('savings',{month:'savingsReportMonthFilter',year:'savingsReportYearFilter',pagination:'savingsPeriodReportPagination'});
bindSavingsPeriodReport('dashboardSavings',{month:'dashboardSavingsReportMonthFilter',year:'dashboardSavingsReportYearFilter',pagination:'dashboardSavingsPeriodReportPagination'});
 $('savingsCalendarPrev').addEventListener('click',()=>{
 const [year,month]=savingsCalendarMonth.split('-').map(Number);
 const previous=new Date(year,month-2,1);
 savingsCalendarMonth=localDate(previous).slice(0,7);
 selectedSavingsDate=null;savingsContributionPage=1;renderSavingsContributionHistory();
});
$('savingsCalendarNext').addEventListener('click',()=>{
 const [year,month]=savingsCalendarMonth.split('-').map(Number);
 const next=new Date(year,month,1);
 savingsCalendarMonth=localDate(next).slice(0,7);
 selectedSavingsDate=null;savingsContributionPage=1;renderSavingsContributionHistory();
});
$('savingsCalendarClearFilter').addEventListener('click',()=>{
 selectedSavingsDate=null;savingsContributionPage=1;renderSavingsContributionHistory();
});
$('savingsContributionCalendarGrid').addEventListener('click',event=>{
 const day=event.target.closest('[data-savings-calendar-date]');if(!day)return;
 selectedSavingsDate=day.dataset.savingsCalendarDate;
 savingsCalendarMonth=selectedSavingsDate.slice(0,7);
 savingsContributionPage=1;renderSavingsContributionHistory();
});
$('savingsContributionPagination').addEventListener('click',event=>{
 const button=event.target.closest('[data-savings-page]');
 if(!button||button.disabled)return;
 savingsContributionPage=Number(button.dataset.savingsPage)||1;
 renderSavingsContributionHistory();
});

window.addEventListener('resize',()=>{const nextSize=getResponsivePaginationPageSize();if(nextSize!==lastResponsivePaginationPageSize){lastResponsivePaginationPageSize=nextSize;transactionPage=1;dailyTransactionPage=1;savingsContributionPage=1;savingsPeriodReportPages={savings:1,dashboardSavings:1};renderDashboard();renderSavingsContributionHistory()}});
window.addEventListener('family-finance:viewchange',event=>{if(event.detail==='savingsGoalsView'&&Date.now()-savingsGoalsLastLoadedAt>30000)void loadSavingsGoals()});
