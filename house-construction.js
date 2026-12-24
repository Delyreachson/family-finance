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
function renderCategories(){
 const render=(type,target,title)=>{
  const list=categories.filter(item=>item.transaction_type===type);
  byId(target).innerHTML='<div class="table-wrap house-category-table-wrap"><table class="house-category-table"><thead><tr><th class="house-category-number">ល.រ</th><th>ឈ្មោះប្រភេទ</th><th class="house-category-actions-heading">សកម្មភាព</th></tr></thead><tbody>'+
   (list.length?list.map((item,index)=>'<tr><td class="house-category-number" data-label="ល.រ">'+(index+1)+'</td><td class="house-category-name" data-label="ឈ្មោះប្រភេទ">'+esc(item.name)+'</td><td class="house-category-actions-cell" data-label="សកម្មភាព"><div class="house-row-actions"><button type="button" class="btn btn-light btn-small" data-house-category-edit="'+esc(item.id)+'">កែ</button><button type="button" class="btn btn-danger btn-small" data-house-category-delete="'+esc(item.id)+'">លុប</button></div></td></tr>').join(''):'<tr><td colspan="3" class="empty">មិនទាន់មានប្រភេទ'+(type==='income'?'ចំណូល':'ចំណាយ')+'</td></tr>')+
   '</tbody></table></div>';
 };
 render('income','houseIncomeCategories','ប្រភេទចំណូល');render('expense','houseExpenseCategories','ប្រភេទចំណាយ');syncCategoryOptions();
}
function filteredTransactions(){return selectedDate?transactions.filter(item=>item.transaction_date===selectedDate):transactions}
function populateHouseReportPeriodOptions(){
 const monthSelect=byId('houseReportMonthFilter'),yearSelect=byId('houseReportYearFilter');
 const years=new Set([String(new Date().getFullYear()),...transactions.map(item=>(item.transaction_date||'').slice(0,4)).filter(year=>/^\\d{4}$/.test(year)),selectedReportYear]);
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
byId('houseCategoryForm').addEventListener('submit',async event=>{
 event.preventDefault();const name=byId('houseNewCategoryName').value.trim(),type=byId('houseNewCategoryType').value;if(!name)return;
 try{const {error}=await db.from('house_construction_categories').insert({transaction_type:type,name});if(error)throw error;byId('houseNewCategoryName').value='';setMsg('houseCategoryMessage','បានបន្ថែមប្រភេទដោយជោគជ័យ។');await load()}catch(error){setMsg('houseCategoryMessage','មិនអាចបន្ថែមប្រភេទបានទេ៖ '+error.message,true)}
});
document.querySelector('.house-category-columns').addEventListener('click',async event=>{
 const edit=event.target.closest('[data-house-category-edit]');
 if(edit){const item=categories.find(row=>row.id===edit.dataset.houseCategoryEdit);if(!item)return;const next=window.prompt('កែឈ្មោះប្រភេទ',item.name);if(next===null)return;const name=next.trim();if(!name){setMsg('houseCategoryMessage','ឈ្មោះប្រភេទមិនអាចទទេបានទេ។',true);return}try{const {error}=await db.from('house_construction_categories').update({name}).eq('id',item.id);if(error)throw error;setMsg('houseCategoryMessage','បានកែឈ្មោះប្រភេទដោយជោគជ័យ។');await load()}catch(error){setMsg('houseCategoryMessage','មិនអាចកែប្រភេទបានទេ៖ '+error.message,true)}return}
 const button=event.target.closest('[data-house-category-delete]');if(!button)return;const item=categories.find(row=>row.id===button.dataset.houseCategoryDelete);if(!item)return;
 if(transactions.some(row=>row.transaction_type===item.transaction_type&&row.category===item.name)){setMsg('houseCategoryMessage','មិនអាចលុបប្រភេទនេះបានទេ ព្រោះមានប្រតិបត្តិការកំពុងប្រើប្រាស់។',true);return}
 if(!window.confirm('តើអ្នកចង់លុបប្រភេទ «'+item.name+'» មែនទេ?'))return;
 try{const {error}=await db.from('house_construction_categories').delete().eq('id',item.id);if(error)throw error;setMsg('houseCategoryMessage','បានលុបប្រភេទដោយជោគជ័យ។');await load()}catch(error){setMsg('houseCategoryMessage','មិនអាចលុបប្រភេទបានទេ៖ '+error.message,true)}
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
