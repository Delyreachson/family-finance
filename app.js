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
const DAILY_EXPENSE_VAPID_PUBLIC_KEY = 'BOw_p21AVzCYl9NXX0Mx9pQpqKsnm2AZxRav8nbe6gORvWy_x7sHyG9rP07LVMibjwvVZY3PdIJcQDS_ruNiRfE';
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
 const color = dark ? '#0c1422' : '#f3f6fb';
 const themeMeta = document.querySelector('meta[name="theme-color"]');
 const statusBarMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
 if(themeMeta)themeMeta.setAttribute('content',color);
 if(statusBarMeta)statusBarMeta.setAttribute('content',dark?'black':'default');
 document.documentElement.style.backgroundColor = color;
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
  if(chart.options.scales?.x){chart.options.scales.x.ticks={...chart.options.scales.x.ticks,color:tickColor};chart.options.scales.x.grid={...chart.options.scales.x.grid,color:gridColor};}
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
const setMessage=(id,msg,error=false)=>{const el=$(id);el.textContent=msg;el.classList.toggle('error',error)};
let toastTimer=null;
function showToast(message,error=false){
 let toast=$('appToast');
 if(!toast){toast=document.createElement('div');toast.id='appToast';toast.className='app-toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');document.body.appendChild(toast)}
 toast.textContent=message;
 toast.classList.toggle('error',error);
 toast.classList.add('visible');
 if(toastTimer)clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>toast.classList.remove('visible'),3600);
}
const today = new Date(); $('date').value = localDate(today);
// Default the transaction date range to today so mobile date inputs never appear blank.
$('dateFromFilter').value = localDate(today);
$('dateToFilter').value = localDate(today);
populateMonthOptions(localDate(today).slice(0,7));
$('yearFilter').innerHTML = `<option value="${today.getFullYear()}">${today.getFullYear()}</option>`;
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

$('monthFilter').addEventListener('change',()=>{transactionPage=1;renderDashboard();syncReportPeriodStepButtons()});$('yearFilter').addEventListener('change',()=>{renderDashboard();syncReportPeriodStepButtons()});
document.querySelectorAll('.report-period-step').forEach(button=>button.addEventListener('click',()=>stepReportPeriod(button.dataset.periodTarget,Number(button.dataset.periodStep))));$('annualYearFilter').addEventListener('change',()=>{renderDashboard();syncAnnualYearStepButtons()});
document.querySelectorAll('.annual-year-segmented [data-annual-year-step]').forEach(button=>button.addEventListener('click',()=>stepAnnualYear(Number(button.dataset.annualYearStep))));
$('chartMode').addEventListener('change',()=>{ $('dashboardChartMode').value=$('chartMode').value;renderChart('financeChart');renderChart('dashboardFinanceChart') });$('dashboardChartMode').addEventListener('change',()=>{ $('chartMode').value=$('dashboardChartMode').value;renderChart('financeChart');renderChart('dashboardFinanceChart') });$('exportAnnualExcelBtn').addEventListener('click',exportAnnualExcel);$('exportExcelBtn').addEventListener('click',exportMonthlyExcel);$('exportPdfBtn').addEventListener('click',exportMonthlyPdf);$('type').addEventListener('change',renderCategoryOptions);$('addCategoryBtn').addEventListener('click',addCategory);$('categoryRows').addEventListener('click',handleCategoryAction);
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
  $('dailyExpenseNotificationEnabled').checked=Boolean(dailyExpenseNotificationSettings.enabled&&deviceReady);
  // Re-sync an existing browser subscription so devices recover after a transient DB issue.
  if(deviceReady){
   const {data:userResult,error:userError}=await db.auth.getUser();
   if(userError||!userResult?.user)throw new Error('សូមចូលគណនីម្តងទៀត មុនពេលធ្វើបច្ចុប្បន្នភាព Push Subscription។');
   const payload={user_id:userResult.user.id,endpoint:subscription.endpoint,subscription:subscription.toJSON(),updated_at:new Date().toISOString()};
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
