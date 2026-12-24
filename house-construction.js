/* Independent House Construction module. Uses separate Supabase tables only. */
(()=>{
'use strict';
const byId=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const localToday=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const formatMoney=value=>new Intl.NumberFormat('km-KH',{maximumFractionDigits:0}).format(Number(value)||0)+' ៛';
const monthNames=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
let transactions=[],categories=[],editingId=null,currentPage=1,selectedDate='',calendarMonth=localToday().slice(0,7),selectedReportMonth=localToday().slice(0,7),selectedReportYear=localToday().slice(0,4),loadedAt=0,loading=null;
const pageSize=()=>window.matchMedia('(max-width: 760px)').matches?5:10;
const notify=(message,isError=false)=>{if(typeof showToast==='function')showToast(message,isError);else window.alert(message)};
const setMsg=(id,message,error=false)=>{const node=byId(id);if(node){node.textContent=message;node.classList.toggle('error',error)}};
function syncCategoryOptions(){
 const type=byId('houseTransactionType').value,current=byId('houseCategory').value;
 const list=categories.filter(item=>item.transaction_type===type);
 byId('houseCategory').innerHTML='<option value="">ជ្រើសរើសប្រភេទ</option>'+list.map(item=>'<option value="'+esc(item.name)+'">'+esc(item.name)+'</option>').join('');
 if(list.some(item=>item.name===current))byId('houseCategory').value=current;
}
const HOUSE_CATEGORY_PAGE_SIZE=5;
let houseCategoryPages={income:1,expense:1};
function renderCategories(){
 const render=(type,target,title)=>{
  const items=categories.filter(item=>item.transaction_type===type);
  const pageCount=Math.max(1,Math.ceil(items.length/HOUSE_CATEGORY_PAGE_SIZE));
  houseCategoryPages[type]=Math.min(Math.max(1,houseCategoryPages[type]||1),pageCount);
  const page=houseCategoryPages[type],startIndex=(page-1)*HOUSE_CATEGORY_PAGE_SIZE;
  const visibleItems=items.slice(startIndex,startIndex+HOUSE_CATEGORY_PAGE_SIZE);
  const body=visibleItems.length?visibleItems.map((item,index)=>'<tr><td class="category-table-number">'+(startIndex+index+1)+'</td><td class="category-table-name">'+esc(item.name)+'</td><td class="category-table-actions"><div class="category-actions"><button class="category-edit-btn" type="button" data-house-category-edit="'+esc(item.id)+'" aria-label="កែឈ្មោះ '+esc(item.name)+'" title="កែឈ្មោះប្រភេទ">✎ កែ</button><button class="category-delete-btn" type="button" data-house-category-delete="'+esc(item.id)+'" aria-label="លុប '+esc(item.name)+'" title="លុប"><svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg> លុប</button></div></td></tr>').join(''):'<tr><td colspan="3" class="empty">មិនទាន់មានប្រភេទ'+(type==='income'?'ចំណូល':'ចំណាយ')+'</td></tr>';
  const pagination=items.length>HOUSE_CATEGORY_PAGE_SIZE?'<div class="transaction-pagination category-table-pagination" aria-label="ទំព័រ '+title+'"><span class="pagination-info">បង្ហាញ '+(startIndex+1)+'–'+Math.min(startIndex+HOUSE_CATEGORY_PAGE_SIZE,items.length)+' នៃ '+items.length+' ប្រភេទ</span><div class="pagination-controls"><button type="button" data-house-category-page-type="'+type+'" data-house-category-page="'+(page-1)+'" '+(page===1?'disabled':'')+' aria-label="ទំព័រមុន">‹</button>'+Array.from({length:pageCount},(_,index)=>{const number=index+1;return '<button type="button" data-house-category-page-type="'+type+'" data-house-category-page="'+number+'" class="'+(number===page?'active':'')+'" '+(number===page?'aria-current="page"':'')+'>'+number+'</button>'}).join('')+'<button type="button" data-house-category-page-type="'+type+'" data-house-category-page="'+(page+1)+'" '+(page===pageCount?'disabled':'')+' aria-label="ទំព័របន្ទាប់">›</button></div></div>':'';
  byId(target).innerHTML='<section class="category-table-section category-table-'+type+'"><div class="category-table-heading"><strong>'+title+'</strong><span class="category-table-count">'+items.length+' ប្រភេទ</span></div><div class="table-wrap category-table-wrap"><table class="category-settings-table"><thead><tr><th class="category-table-number">ល.រ</th><th>ឈ្មោះប្រភេទ</th><th class="category-table-actions">សកម្មភាព</th></tr></thead><tbody>'+body+'</tbody></table></div>'+pagination+'</section>';
 };
 render('income','houseIncomeCategories','ប្រភេទចំណូល');render('expense','houseExpenseCategories','ប្រភេទចំណាយ');syncCategoryOptions();
}
function filteredTransactions(){return selectedDate?transactions.filter(item=>item.transaction_date===selectedDate):transactions}
function populateHouseReportPeriodOptions(){
 const monthSelect=byId('houseReportMonthFilter'),yearSelect=byId('houseReportYearFilter');
 const years=new Set([String(new Date().getFullYear()),...transactions.map(item=>(item.transaction_date||'').slice(0,4)).filter(year=>/^\d{4}$/.test(year)),selectedReportYear]);
 const options=[...years].sort((a,b)=>Number(b)-Number(a));
 monthSelect.innerHTML=options.flatMap(year=>Array.from({length:12},(_,index)=>'<option value="'+year+'-'+String(index+1).padStart(2,'0')+'">'+monthNames[index]+' '+year+'</option>')).join('');
 yearSelect.innerHTML=options.map(year=>'<option value="'+year+'">'+year.replace(/[0-9]/g,d=>'០១២៣៤៥៦៧៨៩'[Number(d)])+'</option>').join('');
 if(![...monthSelect.options].some(option=>option.value===selectedReportMonth))selectedReportMonth=localToday().slice(0,7);
 if(!years.has(selectedReportYear))selectedReportYear=selectedReportMonth.slice(0,4);
 monthSelect.value=selectedReportMonth;yearSelect.value=selectedReportYear;
 monthSelect.dispatchEvent(new Event('change',{bubbles:true}));
 yearSelect.dispatchEvent(new Event('change',{bubbles:true}));
}
function renderSummary(){
 const reportRows=transactions.filter(item=>(item.transaction_date||'').startsWith(selectedReportMonth));
 const income=reportRows.filter(item=>item.transaction_type==='income').reduce((sum,item)=>sum+Number(item.amount||0),0);
 const expense=reportRows.filter(item=>item.transaction_type==='expense').reduce((sum,item)=>sum+Number(item.amount||0),0);
 byId('houseTotalIncome').textContent=formatMoney(income);
 byId('houseTotalExpense').textContent=formatMoney(expense);
 byId('houseBalance').textContent=formatMoney(income-expense);
 byId('houseTransactionCount').textContent=reportRows.length.toLocaleString('km-KH')+' ប្រតិបត្តិការ';
 const visible=filteredTransactions(),sumIn=visible.filter(item=>item.transaction_type==='income').reduce((s,item)=>s+Number(item.amount||0),0),sumOut=visible.filter(item=>item.transaction_type==='expense').reduce((s,item)=>s+Number(item.amount||0),0);
 byId('houseFilteredSummary').innerHTML='<article class="search-total income"><span>ចំណូល</span><strong>'+formatMoney(sumIn)+'</strong></article><article class="search-total expense"><span>ចំណាយ</span><strong>'+formatMoney(sumOut)+'</strong></article><article class="search-total balance"><span>នៅសល់</span><strong>'+formatMoney(sumIn-sumOut)+'</strong></article><article class="search-total count"><span>ចំនួន</span><strong>'+visible.length.toLocaleString('km-KH')+'</strong></article>';
}
function renderCalendar(){
 const [year,month]=calendarMonth.split('-').map(Number),first=new Date(year,month-1,1),days=new Date(year,month,0).getDate(),offset=(first.getDay()+6)%7;
 byId('houseCalendarMonth').textContent=monthNames[month-1]+' '+year;
 const daily={};transactions.filter(item=>(item.transaction_date||'').startsWith(calendarMonth)).forEach(item=>{const day=Number(item.transaction_date.slice(8,10));if(!daily[day])daily[day]={income:0,expense:0};daily[day][item.transaction_type]+=Number(item.amount||0)});
 let cells='';for(let i=0;i<offset;i++)cells+='<span class="calendar-empty" aria-hidden="true"></span>';
 for(let day=1;day<=days;day++){const date=calendarMonth+'-'+String(day).padStart(2,'0'),entry=daily[day]||{income:0,expense:0},active=selectedDate===date;cells+='<button type="button" class="calendar-day'+(active?' selected':'')+(entry.income?' has-income':'')+(entry.expense?' has-expense':'')+'" data-house-date="'+date+'" aria-pressed="'+active+'"><span>'+day+'</span>'+(entry.income?'<i class="calendar-income-dot"></i>':'')+(entry.expense?'<i class="calendar-expense-dot"></i>':'')+'</button>'}
 byId('houseCalendarGrid').innerHTML=cells;
 byId('houseCalendarSelection').textContent=selectedDate?'កំពុងបង្ហាញប្រតិបត្តិការថ្ងៃទី '+selectedDate:'បង្ហាញប្រតិបត្តិការទាំងអស់';
}
function renderTransactions(){
 const rows=filteredTransactions(),size=pageSize(),pages=Math.max(1,Math.ceil(rows.length/size));currentPage=Math.min(currentPage,pages);
 const start=(currentPage-1)*size,visible=rows.slice(start,start+size);
 byId('houseTransactionRows').innerHTML=visible.length?visible.map((item,index)=>'<tr><td class="transaction-number" data-label="ល.រ">'+(start+index+1)+'</td><td data-label="កាលបរិច្ឆេទ">'+esc(item.transaction_date)+'</td><td data-label="ព័ត៌មាន">'+esc(item.category)+'</td><td data-label="ប្រភេទ"><span class="transaction-type '+(item.transaction_type==='income'?'income':'expense')+'">'+(item.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'</span></td><td data-label="ចំនួន" class="'+(item.transaction_type==='income'?'income-text':'expense-text')+'">'+formatMoney(item.amount)+'</td><td data-label="កំណត់ចំណាំ">'+esc(item.description||'—')+'</td><td data-label="សកម្មភាព"><div class="house-row-actions"><button type="button" class="btn btn-light btn-small" data-house-edit="'+esc(item.id)+'">កែ</button><button type="button" class="btn btn-danger btn-small" data-house-delete="'+esc(item.id)+'">លុប</button></div></td></tr>').join():'<tr><td colspan="7" class="empty">មិនទាន់មានប្រតិបត្តិការ'+(selectedDate?' ក្នុងថ្ងៃនេះ':'')+'</td></tr>';
 const nav=byId('houseTransactionPagination');nav.innerHTML=pages>1?'<button type="button" class="btn btn-light btn-small" data-house-page="'+(currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>‹</button><span>ទំព័រ '+currentPage+' / '+pages+'</span><button type="button" class="btn btn-light btn-small" data-house-page="'+(currentPage+1)+'" '+(currentPage===pages?'disabled':'')+'>›</button>':'';
}
function render(){renderSummary();renderCalendar();renderTransactions()}
async function load(){
 if(!db)return;
 if(loading)return loading;
 loading=(async()=>{
  try{
   const [tx,cat]=await Promise.all([
    db.from('house_construction_transactions').select('id,transaction_type,amount,currency,category,description,transaction_date,created_at').order('transaction_date',{ascending:false}).order('created_at',{ascending:false}),
    db.from('house_construction_categories').select('id,transaction_type,name,created_at').order('name',{ascending:true})
   ]);
   if(tx.error)throw tx.error;if(cat.error)throw cat.error;
   transactions=tx.data||[];categories=cat.data||[];loadedAt=Date.now();populateHouseReportPeriodOptions();renderCategories();render();
  }catch(error){setMsg('houseTransactionMessage','មិនអាចផ្ទុកទិន្នន័យសាងសង់ផ្ទះបានទេ៖ '+error.message,true);console.error('House construction load failed:',error)}
 })();
 try{await loading}finally{loading=null}
}
function resetForm(){
 editingId=null;byId('houseTransactionForm').reset();byId('houseTransactionType').value='expense';byId('houseDate').value=localToday();byId('houseFormHeading').textContent='បញ្ចូលប្រតិបត្តិការសាងសង់ផ្ទះ';byId('houseSubmitTransaction').textContent='រក្សាទុកប្រតិបត្តិការ';byId('houseCancelEdit').classList.add('hidden');syncCategoryOptions();
}
byId('houseDate').value=localToday();
byId('houseReportMonthFilter').addEventListener('change',()=>{selectedReportMonth=byId('houseReportMonthFilter').value;if(selectedReportMonth)selectedReportYear=selectedReportMonth.slice(0,4);if(byId('houseReportYearFilter').value!==selectedReportYear)byId('houseReportYearFilter').value=selectedReportYear;renderSummary()});
byId('houseReportYearFilter').addEventListener('change',()=>{selectedReportYear=byId('houseReportYearFilter').value;const month=selectedReportMonth.slice(5,7)||localToday().slice(5,7);selectedReportMonth=selectedReportYear+'-'+month;if([...byId('houseReportMonthFilter').options].some(option=>option.value===selectedReportMonth))byId('houseReportMonthFilter').value=selectedReportMonth;byId('houseReportMonthFilter').dispatchEvent(new Event('change',{bubbles:true}));renderSummary()});
byId('houseTransactionType').addEventListener('change',syncCategoryOptions);
byId('houseTransactionForm').addEventListener('submit',async event=>{
 event.preventDefault();if(!db)return;
 const payload={transaction_type:byId('houseTransactionType').value,amount:Number(byId('houseAmount').value),currency:'KHR',category:byId('houseCategory').value,description:byId('houseDescription').value.trim()||null,transaction_date:byId('houseDate').value};
 if(!payload.category||!Number.isFinite(payload.amount)||payload.amount<=0){setMsg('houseTransactionMessage','សូមបំពេញប្រភេទ និងចំនួនទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ។',true);return}
 const button=byId('houseSubmitTransaction');button.disabled=true;
 try{
  const query=editingId?db.from('house_construction_transactions').update(payload).eq('id',editingId):db.from('house_construction_transactions').insert(payload);
  const {error}=await query;if(error)throw error;
  resetForm();setMsg('houseTransactionMessage','បានរក្សាទុកប្រតិបត្តិការដោយជោគជ័យ។');notify('បានរក្សាទុកប្រតិបត្តិការសាងសង់ផ្ទះដោយជោគជ័យ។');await load();
 }catch(error){setMsg('houseTransactionMessage','មិនអាចរក្សាទុកបានទេ៖ '+error.message,true)}finally{button.disabled=false}
});
byId('houseCancelEdit').addEventListener('click',resetForm);
byId('houseTransactionRows').addEventListener('click',async event=>{
 const edit=event.target.closest('[data-house-edit]'),remove=event.target.closest('[data-house-delete]');
 if(edit){const item=transactions.find(row=>row.id===edit.dataset.houseEdit);if(!item)return;editingId=item.id;byId('houseTransactionType').value=item.transaction_type;syncCategoryOptions();byId('houseAmount').value=item.amount;byId('houseCategory').value=item.category;byId('houseDate').value=item.transaction_date;byId('houseDescription').value=item.description||'';byId('houseFormHeading').textContent='កែប្រែប្រតិបត្តិការសាងសង់ផ្ទះ';byId('houseSubmitTransaction').textContent='រក្សាទុកការកែប្រែ';byId('houseCancelEdit').classList.remove('hidden');byId('houseTransactionForm').scrollIntoView({behavior:'smooth',block:'start'});return}
 if(remove){const item=transactions.find(row=>row.id===remove.dataset.houseDelete);if(!item||!window.confirm('តើអ្នកប្រាកដថាចង់លុបប្រតិបត្តិការនេះមែនទេ?'))return;remove.disabled=true;try{const {error}=await db.from('house_construction_transactions').delete().eq('id',item.id);if(error)throw error;notify('បានលុបប្រតិបត្តិការដោយជោគជ័យ។');await load()}catch(error){notify('មិនអាចលុបបានទេ៖ '+error.message,true);remove.disabled=false}}
});
function openHouseCategoryAdd(){
 const modal=openCategoryModal('បន្ថែមប្រភេទថ្មី','<form id="houseCategoryAddForm" class="form-grid"><label class="full">ប្រភេទ<select id="houseNewCategoryType" required><option value="income">ប្រភេទចំណូល</option><option value="expense" selected>ប្រភេទចំណាយ</option></select></label><label class="full">ឈ្មោះប្រភេទ<input id="houseNewCategoryName" type="text" maxlength="80" required placeholder="បញ្ចូលឈ្មោះប្រភេទថ្មី"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-house-category-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">＋ រក្សាទុកប្រភេទ</button></div><p class="message full" id="houseCategoryAddMessage" role="status"></p></form>');
 const body=modal.querySelector('#transactionModalBody');
 body.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());
 body.querySelector('#houseCategoryAddForm').addEventListener('submit',async event=>{
  event.preventDefault();const type=body.querySelector('#houseNewCategoryType').value,name=body.querySelector('#houseNewCategoryName').value.trim(),button=body.querySelector('button[type="submit"]');
  if(!name){body.querySelector('#houseNewCategoryName').focus();return}
  button.disabled=true;button.textContent='កំពុងរក្សាទុក...';
  try{const {error}=await db.from('house_construction_categories').insert({transaction_type:type,name});if(error)throw error;modal.close();setMsg('houseCategoryMessage','បានបន្ថែមប្រភេទដោយជោគជ័យ។');houseCategoryPages[type]=1;await load()}
  catch(error){setMsg('houseCategoryAddMessage',error.code==='23505'?'ប្រភេទនេះមានរួចហើយ។':error.message,true);button.disabled=false;button.textContent='＋ រក្សាទុកប្រភេទ'}
 });
}
byId('houseAddCategoryBtn').addEventListener('click',openHouseCategoryAdd);
byId('houseCategoryColumns').addEventListener('click',async event=>{
 const pageButton=event.target.closest('[data-house-category-page-type][data-house-category-page]');
 if(pageButton){const type=pageButton.dataset.houseCategoryPageType,page=Number(pageButton.dataset.houseCategoryPage);if((type==='income'||type==='expense')&&Number.isInteger(page)&&page>=1&&page!==houseCategoryPages[type]){houseCategoryPages[type]=page;renderCategories()}return}
 const edit=event.target.closest('[data-house-category-edit]');
 if(edit){
  const item=categories.find(row=>row.id===edit.dataset.houseCategoryEdit);if(!item)return;
  const isMobile=window.matchMedia('(max-width: 760px)').matches;
  const modal=openCategoryModal('កែឈ្មោះប្រភេទ','<form id="houseCategoryEditForm" class="form-grid"><label class="full">ប្រភេទ<input type="text" value="'+(item.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'" disabled></label><label class="full">ឈ្មោះប្រភេទ<input id="houseEditCategoryName" type="text" maxlength="80" required value="'+esc(item.name)+'"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-house-category-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">រក្សាទុកការកែប្រែ</button></div><p class="message full" id="houseCategoryEditMessage" role="status"></p></form>',{focusDialog:isMobile});
  const body=modal.querySelector('#transactionModalBody');body.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());
  body.querySelector('#houseCategoryEditForm').addEventListener('submit',async submitEvent=>{
   submitEvent.preventDefault();const input=body.querySelector('#houseEditCategoryName'),name=input.value.trim(),button=body.querySelector('button[type="submit"]');if(!name){input.focus();return}
   button.disabled=true;button.textContent='កំពុងរក្សាទុក...';
   try{const {error}=await db.from('house_construction_categories').update({name}).eq('id',item.id);if(error)throw error;modal.close();setMsg('houseCategoryMessage','បានកែឈ្មោះប្រភេទដោយជោគជ័យ។');await load()}
   catch(error){setMsg('houseCategoryEditMessage',error.code==='23505'?'ឈ្មោះប្រភេទនេះមានរួចហើយ។':error.message,true);button.disabled=false;button.textContent='រក្សាទុកការកែប្រែ'}
  });
  if(!isMobile)body.querySelector('#houseEditCategoryName').focus({preventScroll:true});
  return;
 }
 const deleteButton=event.target.closest('[data-house-category-delete]');if(!deleteButton)return;
 const item=categories.find(row=>row.id===deleteButton.dataset.houseCategoryDelete);if(!item)return;
 const {count,error:checkError}=await db.from('house_construction_transactions').select('id',{count:'exact',head:true}).eq('transaction_type',item.transaction_type).eq('category',item.name);
 if(checkError){setMsg('houseCategoryMessage',checkError.message,true);return}
 if(count>0){
  const modal=openCategoryModal('មិនអាចលុបប្រភេទនេះបានទេ','<div class="delete-confirm-content"><p>ប្រភេទ «'+esc(item.name)+'» មិនអាចលុបបានទេ។</p><p class="muted">ព្រោះប្រភេទនេះមានក្នុងប្រវត្តិប្រតិបត្តិការសាងសង់ផ្ទះ។ សូមរក្សាទុកប្រវត្តិទិន្នន័យ ឬកែប្រភេទប្រតិបត្តិការជាមុនសិន។</p><div class="delete-confirm-actions"><button type="button" class="btn btn-primary" data-house-category-cancel>យល់ព្រម</button></div></div>');
  modal.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());return;
 }
 const modal=openCategoryModal('បញ្ជាក់ការលុបប្រភេទ','<div class="delete-confirm-content"><p>តើអ្នកប្រាកដថាចង់លុបប្រភេទ «'+esc(item.name)+'» មែនទេ?</p><p class="muted">ប្រភេទ៖ '+(item.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'</p><div class="delete-confirm-actions"><button type="button" class="btn btn-light" data-house-category-cancel>បោះបង់</button><button type="button" class="btn btn-danger" data-house-category-delete>បញ្ជាក់លុប</button></div><p class="message" id="houseCategoryDeleteMessage" role="status"></p></div>');
 const body=modal.querySelector('#transactionModalBody');body.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());
 body.querySelector('[data-house-category-delete]').addEventListener('click',async buttonEvent=>{
  const button=buttonEvent.currentTarget;button.disabled=true;button.textContent='កំពុងលុប...';
  try{const {error}=await db.from('house_construction_categories').delete().eq('id',item.id);if(error)throw error;modal.close();setMsg('houseCategoryMessage','បានលុបប្រភេទដោយជោគជ័យ។');await load()}
  catch(error){setMsg('houseCategoryDeleteMessage',error.message,true);button.disabled=false;button.textContent='បញ្ជាក់លុប'}
 });
});
byId('houseCalendarPrev').addEventListener('click',()=>{const [y,m]=calendarMonth.split('-').map(Number);calendarMonth=new Date(y,m-2,15).toISOString().slice(0,7);renderCalendar()});
byId('houseCalendarNext').addEventListener('click',()=>{const [y,m]=calendarMonth.split('-').map(Number);calendarMonth=new Date(y,m,15).toISOString().slice(0,7);renderCalendar()});
byId('houseCalendarClear').addEventListener('click',()=>{selectedDate='';currentPage=1;render()});
byId('houseCalendarGrid').addEventListener('click',event=>{const button=event.target.closest('[data-house-date]');if(!button)return;selectedDate=button.dataset.houseDate;calendarMonth=selectedDate.slice(0,7);currentPage=1;render()});
byId('houseTransactionPagination').addEventListener('click',event=>{const button=event.target.closest('[data-house-page]');if(!button||button.disabled)return;currentPage=Number(button.dataset.housePage)||1;renderTransactions()});
window.addEventListener('family-finance:viewchange',event=>{if(event.detail==='houseConstructionView'&&Date.now()-loadedAt>30000)void load()});
window.addEventListener('resize',()=>{if(document.getElementById('houseConstructionView')&&!document.getElementById('houseConstructionView').classList.contains('hidden'))renderTransactions()});
window.addEventListener('focus',()=>{if(!document.getElementById('houseConstructionView').classList.contains('hidden')&&Date.now()-loadedAt>30000)void load()});
})();
