/* Independent House Construction module. Uses separate Supabase tables only. */
(()=>{
'use strict';
const byId=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const localToday=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10)};
const formatMoney=value=>new Intl.NumberFormat('km-KH',{maximumFractionDigits:0}).format(Number(value)||0)+' ៛';
const monthNames=['មករា','កុម្ភៈ','មីនា','មេសា','ឧសភា','មិថុនា','កក្កដា','សីហា','កញ្ញា','តុលា','វិច្ឆិកា','ធ្នូ'];
let transactions=[],categories=[],editingId=null,currentPage=1,selectedDate='',dateRangeFilterActive=false,calendarMonth=localToday().slice(0,7),selectedReportMonth=localToday().slice(0,7),selectedReportYear=localToday().slice(0,4),loadedAt=0,loading=null;
// Match the main Transactions filters: show today's date in both range fields on first load.
if(!byId('houseDateFromFilter').value)byId('houseDateFromFilter').value=localToday();
if(!byId('houseDateToFilter').value)byId('houseDateToFilter').value=localToday();
const pageSize=()=>window.matchMedia('(max-width: 760px)').matches?5:10;
const notify=(message,isError=false)=>{if(typeof showToast==='function')showToast(message,isError);else window.alert(message)};
const notifyCategory=(message,isError=false)=>{if(typeof showToast==='function')showToast(message,isError,'center');else notify(message,isError)};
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
function filteredTransactions(){
 const query=byId('houseTransactionSearch').value.trim().toLowerCase();
 const type=byId('houseTransactionTypeFilter').value;
 const category=byId('houseTransactionCategoryFilter').value;
 const from=dateRangeFilterActive?byId('houseDateFromFilter').value:'';
 const to=dateRangeFilterActive?byId('houseDateToFilter').value:'';
 return transactions.filter(item=>{
  const searchable=[item.category,item.description,item.amount,item.transaction_type].join(' ').toLowerCase();
  return (!query||searchable.includes(query))&&(!type||item.transaction_type===type)&&(!category||item.category===category)&&(!from||item.transaction_date>=from)&&(!to||item.transaction_date<=to);
 }).sort((a,b)=>String(b.transaction_date||'').localeCompare(String(a.transaction_date||''))||String(b.created_at||'').localeCompare(String(a.created_at||'')));
}
function syncCategoryFilterOptions(){
 const filter=byId('houseTransactionCategoryFilter'),selected=filter.value,type=byId('houseTransactionTypeFilter').value;
 const list=categories.filter(item=>!type||item.transaction_type===type);
 filter.innerHTML='<option value="">គ្រប់ប្រភេទ</option>'+list.map(item=>'<option value="'+esc(item.name)+'">'+esc(item.name)+(item.transaction_type==='income'?' · ចំណូល':' · ចំណាយ')+'</option>').join('');
 if(list.some(item=>item.name===selected))filter.value=selected;else filter.value='';
}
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
 byId('houseFilteredSummary').innerHTML='<article class="search-total income"><span>ចំណូលសរុប</span><strong>'+formatMoney(sumIn)+'</strong></article><article class="search-total expense"><span>ចំណាយសរុប</span><strong>'+formatMoney(sumOut)+'</strong></article><article class="search-total balance"><span>ទឹកប្រាក់នៅសល់</span><strong>'+formatMoney(sumIn-sumOut)+'</strong></article><article class="search-total count"><span>ចំនួនប្រតិបត្តិការ</span><strong>'+visible.length.toLocaleString('km-KH')+' ប្រតិបត្តិការ</strong></article>';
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
 const rows=filteredTransactions(),size=pageSize(),pageCount=Math.ceil(rows.length/size);
 currentPage=Math.max(1,Math.min(currentPage,Math.max(1,pageCount)));
 const start=(currentPage-1)*size,visible=rows.slice(start,start+size);
 const timeFor=item=>typeof formatRecentActivityTime==='function'?formatRecentActivityTime(item.created_at):'';
 byId('houseTransactionRows').innerHTML=visible.length?visible.map((item,index)=>{
  const income=item.transaction_type==='income',time=timeFor(item);
  return '<tr><td class="transaction-number" data-label="ល.រ">'+(start+index+1)+'</td>'+
   '<td class="transaction-date-time" data-label="កាលបរិច្ឆេទ">'+esc(item.transaction_date)+(time?'<span class="muted transaction-time">'+esc(time)+'</span>':'')+'</td>'+
   '<td data-label="ព័ត៌មាន"><strong>'+esc(item.category)+'</strong></td>'+
   '<td class="'+(income?'amount-in':'amount-out')+'" data-label="ប្រភេទ">'+(income?'ចំណូល':'ចំណាយ')+'</td>'+
   '<td class="'+(income?'amount-in':'amount-out')+'" data-label="ចំនួន">'+(income?'+':'−')+formatMoney(item.amount)+'</td>'+
   '<td data-label="កំណត់ចំណាំ">'+esc(item.description||'—')+'</td>'+
   '<td data-label="សកម្មភាព"><div class="transaction-row-actions">'+
    '<button type="button" class="edit" data-house-edit="'+esc(item.id)+'" aria-label="កែប្រែប្រតិបត្តិការ" title="កែប្រែ">✎ កែ</button>'+
    '<button type="button" class="duplicate" data-house-duplicate="'+esc(item.id)+'" aria-label="ចម្លងប្រតិបត្តិការ" title="ចម្លងប្រតិបត្តិការ">⧉ ចម្លង</button>'+
    '<button type="button" class="delete" data-house-delete="'+esc(item.id)+'" aria-label="លុបប្រតិបត្តិការ" title="លុប"><svg class="delete-icon" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg> លុប</button>'+
   '</div></td></tr>';
 }).join(''):'<tr><td colspan="7" class="empty">រកមិនឃើញប្រតិបត្តិការដែលត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ</td></tr>';
 const nav=byId('houseTransactionPagination');
 if(!rows.length){nav.innerHTML='';return}
 const firstPage=Math.max(1,currentPage-2),lastPage=Math.min(pageCount,firstPage+4),buttons=[];
 for(let page=firstPage;page<=lastPage;page++)buttons.push('<button type="button" class="pagination-page'+(page===currentPage?' active':'')+'" data-house-page="'+page+'" aria-label="ទំព័រ '+page+'" aria-current="'+(page===currentPage?'page':'false')+'">'+page+'</button>');
 nav.innerHTML='<span class="pagination-info">បង្ហាញ '+(start+1)+'–'+Math.min(start+size,rows.length)+' ក្នុង '+rows.length+' ប្រតិបត្តិការ</span><div class="pagination-controls"><button type="button" class="pagination-nav" data-house-page="'+(currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>មុន</button>'+buttons.join('')+'<button type="button" class="pagination-nav" data-house-page="'+(currentPage+1)+'" '+(currentPage===pageCount?'disabled':'')+'>បន្ទាប់</button></div>';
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
   transactions=tx.data||[];categories=cat.data||[];loadedAt=Date.now();populateHouseReportPeriodOptions();renderCategories();syncCategoryFilterOptions();render();
  }catch(error){notify('មិនអាចផ្ទុកទិន្នន័យសាងសង់ផ្ទះបានទេ៖ '+error.message,true);console.error('House construction load failed:',error)}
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
 if(!payload.category||!Number.isFinite(payload.amount)||payload.amount<=0){notify('សូមបំពេញប្រភេទ និងចំនួនទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ។',true);return}
 const button=byId('houseSubmitTransaction');button.disabled=true;
 try{
  const query=editingId?db.from('house_construction_transactions').update(payload).eq('id',editingId):db.from('house_construction_transactions').insert(payload);
  const {error}=await query;if(error)throw error;
  resetForm();notify('បានរក្សាទុកប្រតិបត្តិការសាងសង់ផ្ទះដោយជោគជ័យ។');await load();
 }catch(error){notify('មិនអាចរក្សាទុកបានទេ៖ '+error.message,true)}finally{button.disabled=false}
});
byId('houseCancelEdit').addEventListener('click',resetForm);
function houseActionCategoryOptions(type,selected){
 const options=categories.filter(item=>item.transaction_type===type);
 return '<option value="">ជ្រើសរើសប្រភេទ</option>'+options.map(item=>'<option value="'+esc(item.name)+'"'+(item.name===selected?' selected':'')+'>'+esc(item.name)+'</option>').join('');
}
function openHouseTransactionEditor(item,mode){
 const isEdit=mode==='edit',isMobile=window.matchMedia('(max-width: 760px)').matches;
 const initialType=item?.transaction_type||'expense';
 const initialCategory=item?.category||'';
 const initialDate=isEdit?(item.transaction_date||localToday()):localToday();
 const modal=openCategoryModal(isEdit?'កែប្រែប្រតិបត្តិការ':'ចម្លងប្រតិបត្តិការ',
  '<form id="houseTransactionActionForm" class="form-grid">'+
   '<label>ប្រភេទប្រតិបត្តិការ<select id="houseActionType" required><option value="income"'+(initialType==='income'?' selected':'')+'>ចំណូល</option><option value="expense"'+(initialType==='expense'?' selected':'')+'>ចំណាយ</option></select></label>'+
   '<label>ចំនួនទឹកប្រាក់ (KHR)<input id="houseActionAmount" type="number" min="1" step="1" required value="'+esc(item?.amount??'')+'"></label>'+
   '<label class="full">ប្រភេទ<select id="houseActionCategory" required></select></label>'+
   '<label class="full">កាលបរិច្ឆេទ<input id="houseActionDate" type="date" required value="'+esc(initialDate)+'"></label>'+
   '<label class="full">ព័ត៌មាន / កំណត់ចំណាំ<input id="houseActionDescription" type="text" maxlength="200" value="'+esc(item?.description||'')+'" placeholder="ព័ត៌មានលម្អិត (មិនចាំបាច់)"></label>'+
   '<div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-house-action-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">'+(isEdit?'រក្សាទុកការកែប្រែ':'រក្សាទុកប្រតិបត្តិការថ្មី')+'</button></div>'+
   '<p id="houseTransactionActionMessage" class="message full" role="status" aria-live="polite"></p>'+
  '</form>',{focusDialog:isMobile});
 modal.style.top='';modal.style.left='';modal.style.right='';modal.style.bottom='';modal.style.width='';modal.style.maxHeight='';modal.style.margin='';modal.dataset.fixedTop='';
 if(typeof syncTransactionModalViewport==='function')syncTransactionModalViewport();
 const form=modal.querySelector('#houseTransactionActionForm');
 const typeSelect=form.querySelector('#houseActionType');
 const categorySelect=form.querySelector('#houseActionCategory');
 const message=form.querySelector('#houseTransactionActionMessage');
 const syncOptions=()=>{const selected=categorySelect.value||initialCategory;categorySelect.innerHTML=houseActionCategoryOptions(typeSelect.value,selected);};
 categorySelect.innerHTML=houseActionCategoryOptions(initialType,initialCategory);
 typeSelect.addEventListener('change',()=>{categorySelect.innerHTML=houseActionCategoryOptions(typeSelect.value,'');});
 modal.querySelector('[data-house-action-cancel]').addEventListener('click',()=>modal.close());
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const payload={
   transaction_type:typeSelect.value,
   amount:Number(form.querySelector('#houseActionAmount').value),
   currency:'KHR',
   category:categorySelect.value,
   description:form.querySelector('#houseActionDescription').value.trim()||null,
   transaction_date:form.querySelector('#houseActionDate').value
  };
  if(!payload.category||!Number.isFinite(payload.amount)||payload.amount<=0||!payload.transaction_date){
   message.textContent='សូមបំពេញព័ត៌មាន និងចំនួនទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ។';message.classList.add('error');return;
  }
  const submit=form.querySelector('button[type="submit"]');submit.disabled=true;submit.textContent='កំពុងរក្សាទុក...';
  try{
   const query=isEdit
    ?db.from('house_construction_transactions').update(payload).eq('id',item.id)
    :db.from('house_construction_transactions').insert(payload);
   const {error}=await query;if(error)throw error;
   modal.close();notify(isEdit?'បានកែប្រែប្រតិបត្តិការដោយជោគជ័យ។':'បានចម្លង និងរក្សាទុកប្រតិបត្តិការថ្មីដោយជោគជ័យ។');
   currentPage=1;await load();
  }catch(error){
   message.textContent='មិនអាចរក្សាទុកបានទេ៖ '+error.message;message.classList.add('error');submit.disabled=false;submit.textContent=isEdit?'រក្សាទុកការកែប្រែ':'រក្សាទុកប្រតិបត្តិការថ្មី';
  }
 });
 if(!isMobile)form.querySelector('#houseActionAmount').focus({preventScroll:true});
}
function openHouseTransactionDelete(item,triggerButton){
 const modal=openCategoryModal('បញ្ជាក់ការលុបប្រតិបត្តិការ',
  '<div class="delete-confirm-content"><p>តើអ្នកប្រាកដថាចង់លុបប្រតិបត្តិការនេះមែនទេ?</p><p class="muted">ប្រភេទ៖ '+esc(item.category)+' · ចំនួន៖ '+formatMoney(item.amount)+' · កាលបរិច្ឆេទ៖ '+esc(item.transaction_date||'')+'</p><div class="delete-confirm-actions"><button type="button" class="btn btn-light" data-house-delete-cancel>បោះបង់</button><button type="button" class="btn btn-danger" data-house-delete-confirm>បញ្ជាក់លុប</button></div><p id="houseTransactionDeleteMessage" class="message" role="status" aria-live="polite"></p></div>',
  {focusDialog:window.matchMedia('(max-width: 760px)').matches});
 modal.style.top='';modal.style.left='';modal.style.right='';modal.style.bottom='';modal.style.width='';modal.style.maxHeight='';modal.style.margin='';modal.dataset.fixedTop='';
 if(typeof syncTransactionModalViewport==='function')syncTransactionModalViewport();
 modal.querySelector('[data-house-delete-cancel]').addEventListener('click',()=>modal.close());
 modal.querySelector('[data-house-delete-confirm]').addEventListener('click',async event=>{
  const button=event.currentTarget,message=modal.querySelector('#houseTransactionDeleteMessage');
  button.disabled=true;button.textContent='កំពុងលុប...';if(triggerButton)triggerButton.disabled=true;
  try{
   const {error}=await db.from('house_construction_transactions').delete().eq('id',item.id);if(error)throw error;
   modal.close();notify('បានលុបប្រតិបត្តិការដោយជោគជ័យ។');await load();
  }catch(error){
   message.textContent='មិនអាចលុបបានទេ៖ '+error.message;message.classList.add('error');
   button.disabled=false;button.textContent='បញ្ជាក់លុប';if(triggerButton)triggerButton.disabled=false;
  }
 });
}
byId('houseTransactionRows').addEventListener('click',event=>{
 const edit=event.target.closest('[data-house-edit]');
 const duplicate=event.target.closest('[data-house-duplicate]');
 const remove=event.target.closest('[data-house-delete]');
 if(edit){const item=transactions.find(row=>row.id===edit.dataset.houseEdit);if(item)openHouseTransactionEditor(item,'edit');return}
 if(duplicate){const item=transactions.find(row=>row.id===duplicate.dataset.houseDuplicate);if(item)openHouseTransactionEditor(item,'duplicate');return}
 if(remove){const item=transactions.find(row=>row.id===remove.dataset.houseDelete);if(item)openHouseTransactionDelete(item,remove)}
});
function openHouseCategoryAdd(){
 const modal=openCategoryModal('បន្ថែមប្រភេទថ្មី','<form id="houseCategoryAddForm" class="form-grid"><label class="full">ប្រភេទ<select id="houseNewCategoryType" required><option value="income">ប្រភេទចំណូល</option><option value="expense" selected>ប្រភេទចំណាយ</option></select></label><label class="full">ឈ្មោះប្រភេទ<input id="houseNewCategoryName" type="text" maxlength="80" required placeholder="បញ្ចូលឈ្មោះប្រភេទថ្មី"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-house-category-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">＋ រក្សាទុកប្រភេទ</button></div></form>');
 const body=modal.querySelector('#transactionModalBody');
 body.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());
 body.querySelector('#houseCategoryAddForm').addEventListener('submit',async event=>{
  event.preventDefault();const type=body.querySelector('#houseNewCategoryType').value,name=body.querySelector('#houseNewCategoryName').value.trim(),button=body.querySelector('button[type="submit"]');
  if(!name){body.querySelector('#houseNewCategoryName').focus();return}
  button.disabled=true;button.textContent='កំពុងរក្សាទុក...';
  try{const {error}=await db.from('house_construction_categories').insert({transaction_type:type,name});if(error)throw error;modal.close();notifyCategory('បានបន្ថែមប្រភេទដោយជោគជ័យ។');houseCategoryPages[type]=1;await load()}
  catch(error){notifyCategory(error.code==='23505'?'ប្រភេទនេះមានរួចហើយ។':error.message,true);button.disabled=false;button.textContent='＋ រក្សាទុកប្រភេទ'}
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
  const modal=openCategoryModal('កែឈ្មោះប្រភេទ','<form id="houseCategoryEditForm" class="form-grid"><label class="full">ប្រភេទ<input type="text" value="'+(item.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'" disabled></label><label class="full">ឈ្មោះប្រភេទ<input id="houseEditCategoryName" type="text" maxlength="80" required value="'+esc(item.name)+'"></label><div class="full delete-confirm-actions"><button type="button" class="btn btn-light" data-house-category-cancel>បោះបង់</button><button type="submit" class="btn btn-primary">រក្សាទុកការកែប្រែ</button></div></form>',{focusDialog:isMobile});
  const body=modal.querySelector('#transactionModalBody');body.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());
  body.querySelector('#houseCategoryEditForm').addEventListener('submit',async submitEvent=>{
   submitEvent.preventDefault();const input=body.querySelector('#houseEditCategoryName'),name=input.value.trim(),button=body.querySelector('button[type="submit"]');if(!name){input.focus();return}
   button.disabled=true;button.textContent='កំពុងរក្សាទុក...';
   try{const {error}=await db.from('house_construction_categories').update({name}).eq('id',item.id);if(error)throw error;modal.close();notifyCategory('បានកែឈ្មោះប្រភេទដោយជោគជ័យ។');await load()}
   catch(error){notifyCategory(error.code==='23505'?'ឈ្មោះប្រភេទនេះមានរួចហើយ។':error.message,true);button.disabled=false;button.textContent='រក្សាទុកការកែប្រែ'}
  });
  if(!isMobile)body.querySelector('#houseEditCategoryName').focus({preventScroll:true});
  return;
 }
 const deleteButton=event.target.closest('[data-house-category-delete]');if(!deleteButton)return;
 const item=categories.find(row=>row.id===deleteButton.dataset.houseCategoryDelete);if(!item)return;
 const {count,error:checkError}=await db.from('house_construction_transactions').select('id',{count:'exact',head:true}).eq('transaction_type',item.transaction_type).eq('category',item.name);
 if(checkError){notifyCategory(checkError.message,true);return}
 if(count>0){
  const modal=openCategoryModal('មិនអាចលុបប្រភេទនេះបានទេ','<div class="delete-confirm-content"><p>ប្រភេទ «'+esc(item.name)+'» មិនអាចលុបបានទេ។</p><p class="muted">ព្រោះប្រភេទនេះមានក្នុងប្រវត្តិប្រតិបត្តិការសាងសង់ផ្ទះ។ សូមរក្សាទុកប្រវត្តិទិន្នន័យ ឬកែប្រភេទប្រតិបត្តិការជាមុនសិន។</p><div class="delete-confirm-actions house-category-warning-actions"><button type="button" class="btn btn-primary" data-house-category-cancel>យល់ព្រម</button></div></div>');
  modal.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());return;
 }
 const modal=openCategoryModal('បញ្ជាក់ការលុបប្រភេទ','<div class="delete-confirm-content"><p>តើអ្នកប្រាកដថាចង់លុបប្រភេទ «'+esc(item.name)+'» មែនទេ?</p><p class="muted">ប្រភេទ៖ '+(item.transaction_type==='income'?'ចំណូល':'ចំណាយ')+'</p><div class="delete-confirm-actions house-category-delete-actions"><button type="button" class="btn btn-light" data-house-category-cancel>បោះបង់</button><button type="button" class="btn btn-danger" data-house-category-delete>បញ្ជាក់លុប</button></div></div>');
 const body=modal.querySelector('#transactionModalBody');body.querySelector('[data-house-category-cancel]').addEventListener('click',()=>modal.close());
 body.querySelector('[data-house-category-delete]').addEventListener('click',async buttonEvent=>{
  const button=buttonEvent.currentTarget;button.disabled=true;button.textContent='កំពុងលុប...';
  try{const {error}=await db.from('house_construction_categories').delete().eq('id',item.id);if(error)throw error;modal.close();notifyCategory('បានលុបប្រភេទដោយជោគជ័យ។');await load()}
  catch(error){notifyCategory(error.message,true);button.disabled=false;button.textContent='បញ្ជាក់លុប'}
 });
});
byId('houseCalendarPrev').addEventListener('click',()=>{const [y,m]=calendarMonth.split('-').map(Number);calendarMonth=new Date(y,m-2,15).toISOString().slice(0,7);renderCalendar()});
byId('houseCalendarNext').addEventListener('click',()=>{const [y,m]=calendarMonth.split('-').map(Number);calendarMonth=new Date(y,m,15).toISOString().slice(0,7);renderCalendar()});
byId('houseCalendarClear').addEventListener('click',()=>{selectedDate='';dateRangeFilterActive=false;byId('houseDateFromFilter').value='';byId('houseDateToFilter').value='';currentPage=1;render()});
byId('houseCalendarGrid').addEventListener('click',event=>{const button=event.target.closest('[data-house-date]');if(!button)return;selectedDate=button.dataset.houseDate;dateRangeFilterActive=true;byId('houseDateFromFilter').value=selectedDate;byId('houseDateToFilter').value=selectedDate;calendarMonth=selectedDate.slice(0,7);currentPage=1;render()});
byId('houseTransactionPagination').addEventListener('click',event=>{const button=event.target.closest('[data-house-page]');if(!button||button.disabled)return;currentPage=Number(button.dataset.housePage)||1;renderTransactions()});
['houseTransactionSearch','houseTransactionTypeFilter','houseTransactionCategoryFilter','houseDateFromFilter','houseDateToFilter'].forEach(id=>byId(id).addEventListener(id==='houseTransactionSearch'?'input':'change',()=>{
 if(id==='houseTransactionTypeFilter')syncCategoryFilterOptions();
 if(id==='houseDateFromFilter'||id==='houseDateToFilter'){
  dateRangeFilterActive=Boolean(byId('houseDateFromFilter').value||byId('houseDateToFilter').value);
  const from=byId('houseDateFromFilter').value,to=byId('houseDateToFilter').value;
  selectedDate=from&&to&&from===to?from:'';
  if(selectedDate)calendarMonth=selectedDate.slice(0,7);
 }
 currentPage=1;render();
}));
window.addEventListener('family-finance:viewchange',event=>{if(event.detail==='houseConstructionView'&&Date.now()-loadedAt>30000)void load()});
window.addEventListener('resize',()=>{if(document.getElementById('houseConstructionView')&&!document.getElementById('houseConstructionView').classList.contains('hidden'))renderTransactions()});
window.addEventListener('focus',()=>{if(!document.getElementById('houseConstructionView').classList.contains('hidden')&&Date.now()-loadedAt>30000)void load()});
})();
