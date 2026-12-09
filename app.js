(() => {
"use strict";
const $=id=>document.getElementById(id);
const homeView=$("homeView"),reviewView=$("reviewView"),examView=$("examView"),resultView=$("resultView");

let questionBanks=[];
let activeBankId="";
let editingBankId="";
let draftQuestions=[];
let draftSourceFiles=[];
let examQuestions=[],examSets=[],currentIndex=0,answers={},secondsLeft=0,timerId=null,currentExamLabel="",currentCode="001";

if(window.pdfjsLib)pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
const normalize=s=>s.replace(/\u00a0/g," ").replace(/\r/g,"\n").replace(/[ \t]+/g," ").replace(/\n{3,}/g,"\n\n");
function toast(m){const e=$("toast");e.textContent=m;e.classList.add("show");setTimeout(()=>e.classList.remove("show"),3200)}
function showView(v){[homeView,reviewView,examView,resultView].forEach(x=>x.classList.add("hidden"));v.classList.remove("hidden");window.scrollTo({top:0,behavior:"smooth"})}
function shuffle(a){a=[...a];for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function makeId(prefix="id"){return prefix+"_"+Date.now()+"_"+Math.random().toString(36).slice(2,7)}

// ======================== INDEXEDDB LƯU TRỮ ĐA BỘ ĐỀ + HÌNH ẢNH ========================
const DB_NAME="QuizMasterV3DB",STORE_BANKS="banks";
function openDb(){
 return new Promise((resolve,reject)=>{
  if(!window.indexedDB){reject(new Error("Trình duyệt không hỗ trợ IndexedDB."));return}
  const req=indexedDB.open(DB_NAME,1);
  req.onupgradeneeded=e=>{
   const db=e.target.result;
   if(!db.objectStoreNames.contains(STORE_BANKS))db.createObjectStore(STORE_BANKS,{keyPath:"id"});
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}
async function dbGetAllBanks(){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE_BANKS,"readonly");
  const req=tx.objectStore(STORE_BANKS).getAll();
  req.onsuccess=()=>resolve(req.result||[]);
  req.onerror=()=>reject(req.error);
 });
}
async function dbPutBank(bank){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE_BANKS,"readwrite");
  tx.objectStore(STORE_BANKS).put(bank);
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error);
 });
}
async function dbDeleteBank(id){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE_BANKS,"readwrite");
  tx.objectStore(STORE_BANKS).delete(id);
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error);
 });
}

// ======================== CẤU TRÚC CÂU HỎI & HÌNH ẢNH ========================
function defaultMcOptions(existing=[]){
 return ["A","B","C","D"].map((label,idx)=>({label,text:existing[idx]?.text ?? ""}));
}
function defaultTfStatements(existing=[]){
 return ["a","b","c","d"].map((label,idx)=>({
  label,
  text:existing[idx]?.text ?? "",
  answer:(existing[idx]?.answer==="Đúng"||existing[idx]?.answer==="Sai")?existing[idx].answer:""
 }));
}

function createQuestionByType(type,seed={}){
 const baseText=seed.text??"";
 const explanation=seed.explanation??"";
 const image=seed.image??"";
 const sourceFile=seed.sourceFile??"";
 const inheritedItems=Array.isArray(seed.options)&&seed.options.length
  ? seed.options
  : (Array.isArray(seed.statements)&&seed.statements.length ? seed.statements : []);

 if(type==="mc"){
  const opts=defaultMcOptions(inheritedItems);
  let validAns=opts.some(o=>o.label===seed.answer)?seed.answer:"";
  if(!validAns && Array.isArray(seed.statements)){
   const trueOnes=seed.statements.map((s,idx)=>s.answer==="Đúng"?["A","B","C","D"][idx]:null).filter(Boolean);
   if(trueOnes.length===1)validAns=trueOnes[0];
  }
  return {id:seed.id||makeId("q"),type:"mc",text:baseText,image,sourceFile,options:opts,answer:validAns,explanation};
 }
 if(type==="tf"){
  const stmts=defaultTfStatements(inheritedItems);
  if(seed.type==="mc" && ["A","B","C","D"].includes(seed.answer)){
   const ansIdx=["A","B","C","D"].indexOf(seed.answer);
   stmts.forEach((s,idx)=>{if(!s.answer)s.answer=(idx===ansIdx?"Đúng":"Sai")});
  }
  return {id:seed.id||makeId("q"),type:"tf",text:baseText,image,sourceFile,statements:stmts,explanation};
 }
 return {id:seed.id||makeId("q"),type:"short",text:baseText,image,sourceFile,answer:typeof seed.answer==="string"?seed.answer:"",explanation};
}

function compressImageFile(file,maxWidth=960,quality=0.82){
 return new Promise((resolve,reject)=>{
  if(!file || !file.type.startsWith("image/")){reject(new Error("Vui lòng chọn tệp hình ảnh hợp lệ."));return}
  const reader=new FileReader();
  reader.onerror=()=>reject(new Error("Không đọc được tệp ảnh."));
  reader.onload=()=>{
   const img=new Image();
   img.onerror=()=>reject(new Error("Tệp ảnh bị lỗi hoặc không hỗ trợ."));
   img.onload=()=>{
    let w=img.width,h=img.height;
    if(w>maxWidth){h=Math.round(h*(maxWidth/w));w=maxWidth}
    const canvas=document.createElement("canvas");
    canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="#ffffff";ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);
    resolve(canvas.toDataURL("image/jpeg",quality));
   };
   img.src=reader.result;
  };
  reader.readAsDataURL(file);
 });
}

async function setQuestionImage(index,file){
 if(!draftQuestions[index])return;
 try{
  syncQuestionEditor();
  const dataUrl=await compressImageFile(file);
  draftQuestions[index].image=dataUrl;
  renderQuestionEditor();
  toast(`Đã gắn hình minh họa vào Câu ${index+1}.`);
 }catch(e){toast(e.message||"Không thể thêm hình ảnh.")}
}

// ======================== TÁCH CÂU HỎI TỪ NHIỀU FILE PDF / DOCX ========================
function splitQuestionBlocks(raw){
 const lines=normalize(raw).split("\n").map(x=>x.trim()).filter(x=>x.length);
 const blocks=[];let current=[];
 const startRe=/^(?:#\s*\d{1,3}\b|Câu\s*\d{1,3}\s*[.):\-]?)/i;
 for(const line of lines){
  if(startRe.test(line)&&current.length){blocks.push(current);current=[line]}
  else if(startRe.test(line)&&!current.length)current=[line];
  else if(current.length)current.push(line);
  else current.push(line);
 }
 if(current.length)blocks.push(current);
 return blocks;
}

function parseQuestions(raw,sourceFile=""){
 const blocks=splitQuestionBlocks(raw),questions=[];
 for(const lines of blocks){
  let title=lines[0]||"", bodyLines=lines.slice(1);
  const marker=title.match(/^#\s*\d+\s*(.*)$/);
  let prompt=marker?marker[1].trim():title.replace(/^Câu\s*\d+\s*[.):\-]?\s*/i,"").trim();
  const answerLineIndex=bodyLines.findIndex(x=>/^(?:Đáp\s*án(?:\s*đúng)?|Đáp\s*án\s*chính\s*xác)\s*[:\-]/i.test(x));
  let answerText=answerLineIndex>=0?bodyLines[answerLineIndex].replace(/^(?:Đáp\s*án(?:\s*đúng)?|Đáp\s*án\s*chính\s*xác)\s*[:\-]\s*/i,"").trim():"";
  if(answerLineIndex>=0)bodyLines=bodyLines.slice(0,answerLineIndex);
  const expIndex=bodyLines.findIndex(x=>/^(?:Giải\s*thích|Lời\s*giải|Hướng\s*dẫn\s*giải)\s*[:\-]/i.test(x));
  const explanation=expIndex>=0?bodyLines.slice(expIndex).join(" ").replace(/^(?:Giải\s*thích|Lời\s*giải|Hướng\s*dẫn\s*giải)\s*[:\-]\s*/i,""):"";
  if(expIndex>=0)bodyLines=bodyLines.slice(0,expIndex);

  const marked=bodyLines.map(x=>x.match(/^([ĐS])\.\s*(.+)$/i)).filter(Boolean);
  if(marked.length>=2){
   const statements=marked.map((m,i)=>({label:String.fromCharCode(97+i),text:m[2],answer:/^đ$/i.test(m[1])?"Đúng":"Sai"}));
   questions.push(createQuestionByType("tf",{text:prompt||"Đúng/Sai – nội dung câu hỏi/hình minh họa cần kiểm tra",statements,explanation,sourceFile}));
   continue;
  }

  const upperOpts=bodyLines.map(x=>x.match(/^([A-D])\s*[.)\-:]\s*(.+)$/)).filter(Boolean);
  if(upperOpts.length>=2){
   const before=bodyLines.filter(x=>!/^([A-D])\s*[.)\-:]\s*/.test(x));
   const questionText=[prompt,...before].filter(Boolean).join("\n").trim()||"Câu hỏi có hình/sơ đồ minh họa – hãy bổ sung nội dung nếu cần.";
   const correct=answerText.match(/(?:^|\s)([A-D])(?:[.)]|\s|$)/i);
   questions.push(createQuestionByType("mc",{text:questionText,options:upperOpts.map(m=>({label:m[1].toUpperCase(),text:m[2]})),answer:correct?correct[1].toUpperCase():"",explanation,sourceFile}));
   continue;
  }

  const lowerLettered=bodyLines.map(x=>x.match(/^([a-d])\s*[).\-:]\s*(.+)$/)).filter(Boolean);
  if(lowerLettered.length>=2){
   const before=bodyLines.filter(x=>!/^([a-d])\s*[).\-:]\s*/.test(x));
   const questionText=[prompt,...before].filter(Boolean).join("\n").trim();
   const tfPairs=[...answerText.matchAll(/([a-d])\s*[-:]\s*(đúng|sai|đ|s|true|false)/gi)];
   const singleMcKey=answerText.match(/^(?:câu\s*)?([a-dA-D])(?:[.)]|\s|$)/);
   const looksLikeMcPrompt=/(?:phát\s*biểu|nhận\s*định|kết\s*luận|câu|ý|phương\s*án|đáp\s*án)\s*nào\s*(?:sau\s*đây)?\s*(?:đúng|sai|không\s*đúng|chính\s*xác)/i.test(questionText);

   if(tfPairs.length>=2 || (!singleMcKey && !looksLikeMcPrompt && /đúng\s*hay\s*sai|xét\s*các\s*(?:phát\s*biểu|mệnh\s*đề)/i.test(questionText))){
    const statements=lowerLettered.map(m=>{
     const pair=tfPairs.find(p=>p[1].toLowerCase()===m[1].toLowerCase());
     return {label:m[1].toLowerCase(),text:m[2],answer:pair?(/^đúng|^đ|^true/i.test(pair[2])?"Đúng":"Sai"):""};
    });
    questions.push(createQuestionByType("tf",{text:questionText||"Hãy xét các phát biểu sau",statements,explanation,sourceFile}));
   }else{
    questions.push(createQuestionByType("mc",{
     text:questionText||"Câu hỏi trắc nghiệm – hãy kiểm tra nội dung",
     options:lowerLettered.map(m=>({label:m[1].toUpperCase(),text:m[2]})),
     answer:singleMcKey?singleMcKey[1].toUpperCase():"",
     explanation,
     sourceFile
    }));
   }
   continue;
  }

  if(answerText){
   questions.push(createQuestionByType("short",{text:prompt||bodyLines.join(" ").trim()||"Câu hỏi trả lời ngắn – cần kiểm tra nội dung",answer:answerText,explanation,sourceFile}));
  }
 }
 return questions;
}

async function readPdf(file){
 if(!window.pdfjsLib)throw Error("Không tải được thư viện PDF. Kiểm tra Internet.");
 const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;let all="";
 for(let p=1;p<=pdf.numPages;p++){const page=await pdf.getPage(p),content=await page.getTextContent(),lines=new Map();for(const item of content.items){if(!item.str||!item.str.trim())continue;const y=Math.round(item.transform[5]/3)*3;if(!lines.has(y))lines.set(y,[]);lines.get(y).push({x:item.transform[4],text:item.str})}all+=[...lines.entries()].sort((a,b)=>b[0]-a[0]).map(([,parts])=>parts.sort((a,b)=>a.x-b.x).map(x=>x.text).join(" ")).join("\n")+"\n"}
 return all;
}
async function readDocx(file){if(!window.mammoth)throw Error("Không tải được thư viện Word. Kiểm tra Internet.");return(await mammoth.extractRawText({arrayBuffer:await file.arrayBuffer()})).value}

async function extractQuestionsFromFiles(fileList){
 const files=[...fileList].filter(f=>["pdf","docx"].includes(f.name.split(".").pop().toLowerCase()));
 if(!files.length)throw new Error("Vui lòng chọn tệp định dạng PDF hoặc DOCX.");
 const allQuestions=[],loadedNames=[];
 for(const file of files){
  const ext=file.name.split(".").pop().toLowerCase();
  const text=ext==="pdf"?await readPdf(file):await readDocx(file);
  const qs=parseQuestions(text,file.name);
  allQuestions.push(...qs);
  loadedNames.push(`${file.name} (${qs.length} câu)`);
 }
 return {questions:allQuestions,files,summary:loadedNames};
}

function guessTopicFromFiles(files){
 if(!files.length)return "Chuyên đề mới";
 if(files.length===1)return files[0].name.replace(/\.(pdf|docx)$/i,"");
 return `Tổng hợp ${files.length} tài liệu (${files[0].name.replace(/\.(pdf|docx)$/i,"")}...)`;
}

async function handleMultiFileUpload(fileList){
 if(!fileList||!fileList.length)return;
 $("fileStatus").textContent=`Đang đọc ${fileList.length} tài liệu...`;
 try{
  const {questions,files,summary}=await extractQuestionsFromFiles(fileList);
  if(!questions.length){
   $("fileStatus").textContent="Chưa đọc được câu hỏi từ các file đã chọn.";
   toast("Chưa tách được câu hỏi. Hãy kiểm tra định dạng số câu và đáp án.");
   return;
  }
  const subj=$("subjectInput").value.trim()||"Chưa phân môn";
  const topic=$("topicInput").value.trim()||guessTopicFromFiles(files);

  editingBankId="";
  draftQuestions=questions;
  draftSourceFiles=files.map(f=>f.name);
  $("editorSubjectInput").value=subj;
  $("editorTopicInput").value=topic;
  $("editorSaveMode").value="upsert";
  $("fileStatus").textContent=`Đã đọc ${files.length} file: ${summary.join(", ")}.`;
  renderQuestionEditor();
  showView(reviewView);
  toast(`Đã đọc ${questions.length} câu từ ${files.length} file. Kiểm tra và bấm Lưu vào kho chuyên đề.`);
 }catch(e){
  console.error(e);
  $("fileStatus").textContent="Không thể đọc tài liệu.";
  toast(e.message||"Lỗi đọc file");
 }
}

async function appendFilesToCurrentDraft(fileList){
 if(!fileList||!fileList.length)return;
 syncQuestionEditor();
 try{
  const {questions,files}=await extractQuestionsFromFiles(fileList);
  if(!questions.length){toast("Không tìm thấy câu hỏi hợp lệ trong các file vừa thêm.");return}
  draftQuestions.push(...questions);
  files.forEach(f=>{if(!draftSourceFiles.includes(f.name))draftSourceFiles.push(f.name)});
  renderQuestionEditor();
  toast(`Đã gộp thêm ${questions.length} câu từ ${files.length} file vào chuyên đề này.`);
 }catch(e){toast(e.message||"Lỗi khi nạp thêm file.")}
}

// ======================== TRÌNH SOẠN THẢO CÂU HỎI ========================
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function keyComplete(q){
 if(q.type==="mc")return !!q.answer&&q.options.some(o=>o.label===q.answer);
 if(q.type==="tf")return q.statements.length>0&&q.statements.every(s=>s.answer==="Đúng"||s.answer==="Sai");
 return !!String(q.answer||"").trim();
}
function typeLabel(type){
 if(type==="mc")return "TRẮC NGHIỆM A–D";
 if(type==="tf")return "ĐÚNG / SAI";
 return "TRẢ LỜI NGẮN";
}

function renderQuestionEditor(){
 const subj=$("editorSubjectInput").value.trim()||"Chưa phân môn";
 const topic=$("editorTopicInput").value.trim()||"Chuyên đề chưa đặt tên";
 $("reviewFileName").textContent=`Môn: ${subj} · Chuyên đề: ${topic} · ${draftQuestions.length} câu`;
 const counts={mc:0,tf:0,short:0};draftQuestions.forEach(q=>counts[q.type]++);
 $("detectedSummary").textContent=`Tổng ${draftQuestions.length} câu · ${counts.mc} trắc nghiệm · ${counts.tf} đúng/sai · ${counts.short} trả lời ngắn. Câu thiếu đáp án được đánh dấu màu vàng.`;
 const root=$("questionEditorList");root.innerHTML="";
 draftQuestions.forEach((q,i)=>{
  const card=document.createElement("article");card.className="editor-card"+(keyComplete(q)?"":" needs-key");card.dataset.index=i;
  let body=`<div class="editor-field"><label>Nội dung câu hỏi</label><textarea data-field="text" placeholder="Nhập nội dung câu hỏi...">${escapeHtml(q.text)}</textarea></div>`;
  body+=`<div class="editor-image-zone">${q.image
   ? `<div class="editor-image-preview"><img src="${q.image}" alt="Hình minh họa Câu ${i+1}"><div class="editor-image-actions"><label class="btn-mini">Đổi ảnh<input type="file" accept="image/*" data-action="upload-image" hidden></label><button class="btn-danger-mini" type="button" data-action="remove-image">Xóa ảnh</button></div></div>`
   : `<div class="editor-image-empty"><span>Chưa có hình minh họa (kéo thả ảnh vào thẻ hoặc nhấn Ctrl+V để dán)</span><label class="btn-mini">＋ Thêm ảnh<input type="file" accept="image/*" data-action="upload-image" hidden></label></div>`
  }</div>`;
  if(q.type==="mc"){
   const opts=defaultMcOptions(q.options);
   body+=`<div class="editor-options">`+opts.map((o,j)=>`<div class="editor-option"><label>${o.label}</label><input type="text" data-option="${j}" value="${escapeHtml(o.text)}" placeholder="Nội dung phương án ${o.label}..."><input type="radio" name="correct-${i}" data-correct="${o.label}" ${q.answer===o.label?"checked":""} title="Chọn đáp án đúng ${o.label}"></div>`).join("")+`</div><div class="editor-field"><label>Giải thích (không bắt buộc)</label><textarea data-field="explanation">${escapeHtml(q.explanation||"")}</textarea></div>`;
  }else if(q.type==="tf"){
   const stmts=defaultTfStatements(q.statements);
   body+=stmts.map((s,j)=>`<div class="editor-statement"><label>${s.label})</label><textarea data-statement="${j}" placeholder="Nhập mệnh đề ${s.label}...">${escapeHtml(s.text)}</textarea><select data-statement-answer="${j}"><option value="">Chọn đáp án</option><option value="Đúng" ${s.answer==="Đúng"?"selected":""}>Đúng</option><option value="Sai" ${s.answer==="Sai"?"selected":""}>Sai</option></select></div>`).join("")+`<div class="editor-field"><label>Giải thích (không bắt buộc)</label><textarea data-field="explanation">${escapeHtml(q.explanation||"")}</textarea></div>`;
  }else{
   body+=`<div class="editor-field"><label>Đáp án đúng (trả lời ngắn)</label><input type="text" data-field="answer" value="${escapeHtml(q.answer||"")}" placeholder="Nhập đáp án số hoặc cụm từ..."></div><div class="editor-field"><label>Giải thích (không bắt buộc)</label><textarea data-field="explanation">${escapeHtml(q.explanation||"")}</textarea></div>`;
  }
  const srcBadge=q.sourceFile?`<span class="source-file-tag" title="${escapeHtml(q.sourceFile)}">📄 ${escapeHtml(q.sourceFile)}</span>`:"";
  card.innerHTML=`<div class="editor-card-head"><div class="editor-card-head-left"><strong>Câu ${i+1}</strong><select class="card-type-select" data-action="change-type" aria-label="Loại câu hỏi ${i+1}"><option value="mc" ${q.type==="mc"?"selected":""}>Trắc nghiệm A–D</option><option value="tf" ${q.type==="tf"?"selected":""}>Đúng / Sai</option><option value="short" ${q.type==="short"?"selected":""}>Trả lời ngắn</option></select><span class="editor-tag">${typeLabel(q.type)}</span>${srcBadge}</div><div class="editor-card-head-right"><label class="btn-mini">🖼 Thêm ảnh<input type="file" accept="image/*" data-action="upload-image" hidden></label><button class="btn-mini" type="button" data-action="format-template">Chuẩn hóa khung</button></div></div>${body}<div class="editor-card-foot"><span class="editor-tag ${keyComplete(q)?"":"missing"}">${keyComplete(q)?"Đã có đáp án":"Cần bổ sung đáp án"}</span><button class="remove-question" type="button">Xóa câu này</button></div>`;
  root.append(card);
 });
}

function syncQuestionEditor(){
 document.querySelectorAll(".editor-card").forEach(card=>{
  const i=Number(card.dataset.index),q=draftQuestions[i];if(!q)return;
  const text=card.querySelector('[data-field="text"]');if(text)q.text=text.value.trim();
  const ex=card.querySelector('[data-field="explanation"]');if(ex)q.explanation=ex.value.trim();
  if(q.type==="mc"){
   q.options=defaultMcOptions(q.options);
   q.options.forEach((o,j)=>{const el=card.querySelector(`[data-option="${j}"]`);if(el)o.text=el.value.trim()});
   const chosen=card.querySelector('input[type="radio"]:checked');q.answer=chosen?.dataset.correct||"";
  }else if(q.type==="tf"){
   q.statements=defaultTfStatements(q.statements);
   q.statements.forEach((s,j)=>{const t=card.querySelector(`[data-statement="${j}"]`),a=card.querySelector(`[data-statement-answer="${j}"]`);if(t)s.text=t.value.trim();if(a)s.answer=a.value});
  }else{
   const a=card.querySelector('[data-field="answer"]');if(a)q.answer=a.value.trim();
  }
 });
}

function convertQuestionType(index,newType){
 syncQuestionEditor();
 const current=draftQuestions[index];
 if(!current||!["mc","tf","short"].includes(newType))return;
 draftQuestions[index]=createQuestionByType(newType,current);
 renderQuestionEditor();
 toast(`Đã chuyển Câu ${index+1} sang dạng ${typeLabel(newType)} và giữ nguyên nội dung.`);
}

function convertAllQuestionsType(newType){
 if(!draftQuestions.length)return;
 syncQuestionEditor();
 draftQuestions=draftQuestions.map(q=>createQuestionByType(newType,q));
 renderQuestionEditor();
 toast(`Đã chuyển toàn bộ ${draftQuestions.length} câu sang dạng ${typeLabel(newType)}.`);
}

function formatQuestionTemplate(index){
 syncQuestionEditor();
 const current=draftQuestions[index];
 if(!current)return;
 if(current.type==="mc"){
  current.options=defaultMcOptions(current.options);
  if(!current.text.trim())current.text="Chọn đáp án đúng nhất:";
 }else if(current.type==="tf"){
  current.statements=defaultTfStatements(current.statements);
  if(!current.text.trim())current.text="Xét tính đúng/sai của các phát biểu sau:";
 }else{
  if(!current.text.trim())current.text="Điền kết quả ngắn gọn:";
 }
 renderQuestionEditor();
 toast(`Đã chuẩn hóa định dạng khung cho Câu ${index+1}.`);
}

function addQuestion(){
 syncQuestionEditor();
 const chosenType=$("newQuestionTypeSelect")?.value||"mc";
 draftQuestions.push(createQuestionByType(chosenType,{text:""}));
 renderQuestionEditor();
 const lastCard=$("questionEditorList").lastElementChild;
 if(lastCard)lastCard.scrollIntoView({behavior:"smooth",block:"center"});
 toast(`Đã thêm câu hỏi mới (${typeLabel(chosenType)}).`);
}

async function saveDraftToBank(){
 syncQuestionEditor();
 if(!draftQuestions.length){toast("Chuyên đề chưa có câu hỏi nào.");return}
 const subject=$("editorSubjectInput").value.trim()||"Chưa phân môn";
 const topic=$("editorTopicInput").value.trim()||"Chuyên đề không tên";
 const saveMode=$("editorSaveMode").value;
 const incomplete=draftQuestions.filter(q=>!keyComplete(q)).length;
 if(incomplete&&!confirm(`Còn ${incomplete} câu chưa có đáp án đúng. Vẫn lưu chuyên đề này vào kho?`))return;

 const isSaveAsNew=(saveMode==="saveAsNew" || !editingBankId);
 const id=isSaveAsNew ? makeId("bank") : editingBankId;
 const clonedQuestions=JSON.parse(JSON.stringify(draftQuestions)).map(q=>({...q,id:q.id||makeId("q")}));
 const bankRecord={
  id,
  subject,
  topic,
  sourceFiles:[...draftSourceFiles],
  updatedAt:new Date().toLocaleString("vi-VN"),
  timestamp:Date.now(),
  questions:clonedQuestions
 };

 try{
  await dbPutBank(bankRecord);
  await publishBankToCloud(bankRecord);
await fetchCloudExams();
  await reloadBanksAndRender(id);await fetchCloudExams();
$("refreshCloudExamsBtn")?.addEventListener("click", fetchCloudExams);
  showView(homeView);
  toast(`Đã lưu [${subject} · ${topic}] (${clonedQuestions.length} câu) vào kho!`);
 }catch(err){
  console.error(err);
  toast("Không thể lưu vào IndexedDB. Hãy thử xuất file sao lưu JSON.");
 }
}

// ======================== KHO CHUYÊN ĐỀ & TẠO ĐỀ TỔNG HỢP ========================
async function migrateLegacyLocalStorageIfNeeded(){
 try{
  const raw=localStorage.getItem("qm2_question_bank");
  if(!raw)return;
  const legacy=JSON.parse(raw);
  if(legacy?.questions?.length){
   const bank={
    id:makeId("bank"),
    subject:"Ngân hàng cũ",
    topic:legacy.file||"Đề đã lưu trước đó",
    sourceFiles:legacy.file?[legacy.file]:[],
    updatedAt:new Date().toLocaleString("vi-VN"),
    timestamp:Date.now(),
    questions:legacy.questions
   };
   await dbPutBank(bank);
   localStorage.removeItem("qm2_question_bank");
  }
 }catch{}
}

async function reloadBanksAndRender(selectId=null){
 questionBanks=(await dbGetAllBanks()).sort((a,b)=>(b.timestamp||0)-(a.timestamp||0));
 if(selectId)activeBankId=selectId;
 else if(activeBankId && !activeBankId.startsWith("subject:") && activeBankId!=="ALL" && !questionBanks.some(b=>b.id===activeBankId)){
  activeBankId=questionBanks[0]?.id||"";
 }else if(!activeBankId && questionBanks.length){
  activeBankId=questionBanks[0].id;
 }
 renderSubjectFiltersAndSelectors();
 renderBankList();
 updateActiveExamSourceUI();
}

function getUniqueSubjects(){
 return [...new Set(questionBanks.map(b=>b.subject.trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"vi"));
}

function renderSubjectFiltersAndSelectors(){
 const subjects=getUniqueSubjects();
 const filterEl=$("subjectFilter");
 const prevFilter=filterEl.value;
 filterEl.innerHTML='<option value="all">Tất cả môn học</option>'+subjects.map(s=>`<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
 if(subjects.includes(prevFilter))filterEl.value=prevFilter;

 const selectEl=$("bankSelect");
 if(!questionBanks.length){
  selectEl.innerHTML='<option value="">-- Chưa có chuyên đề nào trong kho --</option>';
  return;
 }
 let html="";
 if(questionBanks.length>1){
  const totalAll=questionBanks.reduce((sum,b)=>sum+b.questions.length,0);
  html+=`<option value="ALL">🌐 Trộn tất cả các môn (${totalAll} câu)</option>`;
 }
 subjects.forEach(s=>{
  const subBanks=questionBanks.filter(b=>b.subject===s);
  const subTotal=subBanks.reduce((sum,b)=>sum+b.questions.length,0);
  html+=`<optgroup label="Môn: ${escapeHtml(s)}">`;
  if(subBanks.length>1){
   html+=`<option value="subject:${escapeHtml(s)}">📚 Trộn toàn bộ môn ${escapeHtml(s)} (${subTotal} câu)</option>`;
  }
  subBanks.forEach(b=>{
   html+=`<option value="${b.id}">📑 ${escapeHtml(b.topic)} (${b.questions.length} câu)</option>`;
  });
  html+=`</optgroup>`;
 });
 selectEl.innerHTML=html;
 if(activeBankId && [...selectEl.options].some(o=>o.value===activeBankId)){
  selectEl.value=activeBankId;
 }else if(selectEl.options.length){
  activeBankId=selectEl.options[0].value;
  selectEl.value=activeBankId;
 }
}

function resolveExamSourcePool(sourceKey){
 if(!sourceKey)return {label:"",questions:[]};
 if(sourceKey==="ALL"){
  return {
   label:"Tổng hợp tất cả các môn",
   questions:questionBanks.flatMap(b=>b.questions)
  };
 }
 if(sourceKey.startsWith("subject:")){
  const subj=sourceKey.slice("subject:".length);
  return {
   label:`Tổng hợp môn ${subj}`,
   questions:questionBanks.filter(b=>b.subject===subj).flatMap(b=>b.questions)
  };
 }
 const found=questionBanks.find(b=>b.id===sourceKey);
 return found
  ? {label:`${found.subject} · ${found.topic}`,questions:found.questions}
  : {label:"",questions:[]};
}

function updateActiveExamSourceUI(){
 const pool=resolveExamSourcePool(activeBankId);
 $("bankTotalCount").textContent=questionBanks.length;
 if(!pool.questions.length){
  $("activeBankBadge").textContent="Chưa chọn bộ đề";
  $("generateBtn").disabled=true;
  return;
 }
 $("activeBankBadge").textContent=`${pool.label} (${pool.questions.length} câu)`;
 $("generateBtn").disabled=false;
}

function renderBankList(){
 const listEl=$("bankList");
 const filterSubj=$("subjectFilter").value;
 const keyword=$("bankSearchInput").value.trim().toLowerCase();
 const filtered=questionBanks.filter(b=>{
  const matchSubj=(filterSubj==="all" || b.subject===filterSubj);
  const matchKw=(!keyword || b.topic.toLowerCase().includes(keyword) || b.subject.toLowerCase().includes(keyword));
  return matchSubj && matchKw;
 });
 if(!filtered.length){
  listEl.innerHTML=`<p class="muted">${questionBanks.length?"Không tìm thấy chuyên đề phù hợp bộ lọc.":"Chưa có chuyên đề nào được lưu. Hãy tải file lên hoặc bấm ＋ Tạo bộ mới."}</p>`;
  return;
 }
 listEl.innerHTML="";
 filtered.forEach(b=>{
  const incomplete=b.questions.filter(q=>!keyComplete(q)).length;
  const item=document.createElement("div");
  item.className="bank-item"+(activeBankId===b.id?" selected":"");
  item.innerHTML=`
   <div class="bank-item-top">
    <div>
     <span class="bank-subject-pill">${escapeHtml(b.subject)}</span>
     <div class="bank-item-title">${escapeHtml(b.topic)}</div>
    </div>
   </div>
   <div class="bank-item-meta">${b.questions.length} câu${incomplete?` · <span style="color:#b4690e;font-weight:700">${incomplete} câu thiếu đáp án</span>`:" · Đủ đáp án"} · Lưu lúc ${escapeHtml(b.updatedAt||"")}</div>
   <div class="bank-item-actions">
    <button class="bank-act-btn primary" type="button" data-bank-act="select" data-id="${b.id}">Chọn tạo đề</button>
    <button class="bank-act-btn" type="button" data-bank-act="edit" data-id="${b.id}">Sửa / Thêm câu</button>
    <button class="bank-act-btn danger" type="button" data-bank-act="delete" data-id="${b.id}">Xóa</button>
   </div>
  `;
  listEl.append(item);
 });
}

function openBankForEditing(bankId){
 const bank=questionBanks.find(b=>b.id===bankId);
 if(!bank)return;
 editingBankId=bank.id;
 draftQuestions=JSON.parse(JSON.stringify(bank.questions));
 draftSourceFiles=[...(bank.sourceFiles||[])];
 $("editorSubjectInput").value=bank.subject;
 $("editorTopicInput").value=bank.topic;
 $("editorSaveMode").value="upsert";
 renderQuestionEditor();
 showView(reviewView);
}

function openNewManualBank(){
 editingBankId="";
 draftQuestions=[createQuestionByType("mc",{text:""})];
 draftSourceFiles=[];
 $("editorSubjectInput").value=$("subjectInput").value.trim()||"";
 $("editorTopicInput").value=$("topicInput").value.trim()||"";
 $("editorSaveMode").value="upsert";
 renderQuestionEditor();
 showView(reviewView);
}

// ======================== SAO LƯU & KHÔI PHỤC TOÀN BỘ KHO RA FILE JSON ========================
async function exportBanksBackup(){
 const all=await dbGetAllBanks();
 if(!all.length){toast("Kho chuyên đề đang trống, chưa có dữ liệu để xuất.");return}
 const payload={app:"QuizMasterV3",exportedAt:new Date().toISOString(),banks:all};
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
 const url=URL.createObjectURL(blob);
 const a=document.createElement("a");
 a.href=url;
 a.download=`QuizMaster_KhoChuyenDe_${new Date().toISOString().slice(0,10)}.json`;
 a.click();
 URL.revokeObjectURL(url);
 toast(`Đã xuất ${all.length} chuyên đề ra file sao lưu JSON.`);
}

async function importBanksBackup(file){
 if(!file)return;
 try{
  const text=await file.text();
  const data=JSON.parse(text);
  const incoming=Array.isArray(data)?data:(Array.isArray(data.banks)?data.banks:[]);
  if(!incoming.length)throw new Error("File sao lưu không có dữ liệu chuyên đề hợp lệ.");
  let importedCount=0;
  for(const b of incoming){
   if(!Array.isArray(b.questions))continue;
   const record={
    id:b.id||makeId("bank"),
    subject:String(b.subject||"Chưa phân môn"),
    topic:String(b.topic||"Chuyên đề nhập từ sao lưu"),
    sourceFiles:Array.isArray(b.sourceFiles)?b.sourceFiles:[],
    updatedAt:b.updatedAt||new Date().toLocaleString("vi-VN"),
    timestamp:b.timestamp||Date.now(),
    questions:b.questions
   };
   await dbPutBank(record);
   importedCount++;
  }
  await reloadBanksAndRender();
  toast(`Đã khôi phục ${importedCount} chuyên đề vào kho.`);
 }catch(e){
  toast(e.message||"Lỗi khi đọc file sao lưu JSON.");
 }
}

// ======================== GẮN SỰ KIỆN GIAO DIỆN ========================
$("fileInput").addEventListener("change",e=>{handleMultiFileUpload(e.target.files);e.target.value=""});
const dz=$("dropzone");
["dragenter","dragover"].forEach(x=>dz.addEventListener(x,e=>{e.preventDefault();dz.classList.add("dragover")}));
["dragleave","drop"].forEach(x=>dz.addEventListener(x,e=>{e.preventDefault();dz.classList.remove("dragover")}));
dz.addEventListener("drop",e=>handleMultiFileUpload(e.dataTransfer.files));

$("appendFilesInput").addEventListener("change",e=>{appendFilesToCurrentDraft(e.target.files);e.target.value=""});
$("newManualBankBtn").addEventListener("click",openNewManualBank);
$("subjectFilter").addEventListener("change",renderBankList);
$("bankSearchInput").addEventListener("input",renderBankList);
$("bankSelect").addEventListener("change",e=>{
 activeBankId=e.target.value;
 $("codePicker").classList.add("hidden");
 renderBankList();
 updateActiveExamSourceUI();
});

$("bankList").addEventListener("click",async e=>{
 const btn=e.target.closest("[data-bank-act]");if(!btn)return;
 const id=btn.dataset.id,act=btn.dataset.bankAct;
 if(act==="select"){
  activeBankId=id;
  $("bankSelect").value=id;
  $("codePicker").classList.add("hidden");
  renderBankList();
  updateActiveExamSourceUI();
  toast("Đã chọn chuyên đề để tạo mã đề.");
 }else if(act==="edit"){
  openBankForEditing(id);
 }else if(act==="delete"){
  const target=questionBanks.find(b=>b.id===id);
  if(target && confirm(`Xóa chuyên đề "${target.subject} · ${target.topic}" khỏi kho?`)){
   await dbDeleteBank(id);
   await reloadBanksAndRender();
   toast("Đã xóa chuyên đề khỏi kho.");
  }
 }
});

$("exportBackupBtn").addEventListener("click",exportBanksBackup);
$("importBackupInput").addEventListener("change",e=>{importBanksBackup(e.target.files?.[0]);e.target.value=""});

$("addQuestionBtn").addEventListener("click",addQuestion);
$("bulkMcBtn").addEventListener("click",()=>convertAllQuestionsType("mc"));
$("bulkTfBtn").addEventListener("click",()=>convertAllQuestionsType("tf"));
$("bulkShortBtn").addEventListener("click",()=>convertAllQuestionsType("short"));
$("saveBankBtn").addEventListener("click",saveDraftToBank);
$("saveBankBottomBtn").addEventListener("click",saveDraftToBank);
$("backToUploadBtn").addEventListener("click",()=>showView(homeView));
$("editorSubjectInput").addEventListener("input",()=>{
 $("reviewFileName").textContent=`Môn: ${$("editorSubjectInput").value.trim()||"Chưa phân môn"} · Chuyên đề: ${$("editorTopicInput").value.trim()||"Chuyên đề chưa đặt tên"} · ${draftQuestions.length} câu`;
});
$("editorTopicInput").addEventListener("input",()=>{
 $("reviewFileName").textContent=`Môn: ${$("editorSubjectInput").value.trim()||"Chưa phân môn"} · Chuyên đề: ${$("editorTopicInput").value.trim()||"Chuyên đề chưa đặt tên"} · ${draftQuestions.length} câu`;
});

const editorList=$("questionEditorList");
editorList.addEventListener("change",e=>{
 const card=e.target.closest(".editor-card");if(!card)return;
 const i=Number(card.dataset.index);
 if(e.target.matches('[data-action="change-type"]'))convertQuestionType(i,e.target.value);
 else if(e.target.matches('[data-action="upload-image"]')){const file=e.target.files?.[0];if(file)setQuestionImage(i,file)}
});
editorList.addEventListener("click",e=>{
 const card=e.target.closest(".editor-card");if(!card)return;
 const i=Number(card.dataset.index);
 if(e.target.classList.contains("remove-question")){draftQuestions.splice(i,1);renderQuestionEditor()}
 else if(e.target.matches('[data-action="format-template"]'))formatQuestionTemplate(i);
 else if(e.target.matches('[data-action="remove-image"]')){
  syncQuestionEditor();
  if(draftQuestions[i])draftQuestions[i].image="";
  renderQuestionEditor();
  toast(`Đã xóa hình minh họa ở Câu ${i+1}.`);
 }
});
editorList.addEventListener("paste",e=>{
 const card=e.target.closest(".editor-card");if(!card)return;
 const items=e.clipboardData?.items||[];
 for(const item of items){
  if(item.type.startsWith("image/")){e.preventDefault();const file=item.getAsFile();if(file)setQuestionImage(Number(card.dataset.index),file);break}
 }
});
editorList.addEventListener("dragover",e=>{const card=e.target.closest(".editor-card");if(card){e.preventDefault();card.classList.add("img-dragover")}});
editorList.addEventListener("dragleave",e=>{const card=e.target.closest(".editor-card");if(card)card.classList.remove("img-dragover")});
editorList.addEventListener("drop",e=>{
 const card=e.target.closest(".editor-card");if(!card)return;
 card.classList.remove("img-dragover");
 const file=e.dataTransfer?.files?.[0];
 if(file && file.type.startsWith("image/")){e.preventDefault();setQuestionImage(Number(card.dataset.index),file)}
});

// ======================== TẠO MÃ ĐỀ & LÀM BÀI THI ========================
function makeSet(code,source,count,shuffleQ,shuffleO){
 let pool=shuffleQ?shuffle(source):[...source];if(count!=="all")pool=pool.slice(0,Number(count));
 return pool.map(q=>{
  const copy=JSON.parse(JSON.stringify(q));
  if(copy.type==="mc"&&shuffleO){const correct=copy.options.find(o=>o.label===copy.answer)?.text;copy.options=shuffle(copy.options).map((o,i)=>({...o,label:String.fromCharCode(65+i)}));copy.answer=copy.options.find(o=>o.text===correct)?.label||copy.answer}
  return copy;
 });
}
function generateSets(){
 const poolObj=resolveExamSourcePool(activeBankId);
 if(!poolObj.questions.length){toast("Vui lòng chọn một chuyên đề hoặc môn học để tạo đề.");return}
 const incomplete=poolObj.questions.filter(q=>!keyComplete(q)).length;
 if(incomplete){toast(`Nguồn đã chọn còn ${incomplete} câu thiếu đáp án. Hãy mở Sửa / Thêm câu để bổ sung.`);return}
 const n=Number($("codeCount").value),count=$("questionCount").value,source=[...poolObj.questions];
 if(n>1&&source.length<2){toast("Cần ít nhất 2 câu để tạo nhiều mã đề.");return}
 currentExamLabel=poolObj.label;
 examSets=[];for(let i=1;i<=n;i++){const code=String(i).padStart(3,"0");examSets.push({code,questions:makeSet(code,source,count,$("shuffleQuestions").checked,$("shuffleOptions").checked)})}
 $("codeButtons").innerHTML="";examSets.forEach(set=>{const b=document.createElement("button");b.className="code-button";b.textContent="Mã đề "+set.code;b.addEventListener("click",()=>startExam(set));$("codeButtons").append(b)});
 $("codePicker").classList.remove("hidden");toast(`Đã tạo ${n} mã đề cho [${currentExamLabel}].`);
}
$("generateBtn").addEventListener("click",generateSets);

function startExam(set){
 examQuestions=set.questions;currentCode=set.code;currentIndex=0;answers={};secondsLeft=Number($("duration").value)*60;$("examCode").textContent=`${currentExamLabel} · MÃ ĐỀ ${currentCode}`;
 showView(examView);renderQuestion();renderNav();updateTimer();clearInterval(timerId);
 if(secondsLeft>0)timerId=setInterval(()=>{secondsLeft--;updateTimer();if(secondsLeft<=0){clearInterval(timerId);finishExam(true)}},1000);else $("timer").textContent="Không giới hạn";
}
function updateTimer(){const m=Math.floor(secondsLeft/60),s=secondsLeft%60;$("timer").textContent=`${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;$("timer").style.color=secondsLeft<=60?"#d94b55":""}
function isAnswered(q){const a=answers[q.id];if(q.type==="mc")return !!a;if(q.type==="short")return !!(a&&a.trim());if(q.type==="tf")return !!a&&q.statements.every(s=>a[s.label]);return false}
function renderQuestion(){
 const q=examQuestions[currentIndex];if(!q)return;$("questionNumber").textContent=`CÂU ${currentIndex+1} / ${examQuestions.length}`;$("questionText").textContent=q.text;$("typeBadge").textContent=typeLabel(q.type);
 const imgBox=$("questionImageBox"),imgEl=$("questionImage");
 if(q.image){imgEl.src=q.image;imgBox.classList.remove("hidden")}else{imgEl.removeAttribute("src");imgBox.classList.add("hidden")}
 $("options").innerHTML="";$("shortAnswerWrap").classList.toggle("hidden",q.type!=="short");$("options").classList.toggle("hidden",q.type==="short");
 if(q.type==="mc")q.options.forEach(o=>{const b=document.createElement("button");b.type="button";b.className="option"+(answers[q.id]===o.label?" selected":"");const l=document.createElement("span");l.className="option-letter";l.textContent=o.label;const t=document.createElement("span");t.textContent=o.text;b.append(l,t);b.onclick=()=>{answers[q.id]=o.label;renderQuestion();renderNav()};$("options").append(b)});
 if(q.type==="tf"){const wrap=document.createElement("div");wrap.className="tf-list";q.statements.forEach(s=>{const item=document.createElement("div");item.className="tf-item";const text=document.createElement("div");text.className="tf-statement";text.textContent=`${s.label}) ${s.text}`;const controls=document.createElement("div");controls.className="tf-controls";["Đúng","Sai"].forEach(v=>{const b=document.createElement("button");b.textContent=v;b.className=answers[q.id]?.[s.label]===v?"active":"";b.onclick=()=>{answers[q.id]={...(answers[q.id]||{}),[s.label]:v};renderQuestion();renderNav()};controls.append(b)});item.append(text,controls);wrap.append(item)});$("options").append(wrap)}
 if(q.type==="short"){$("shortAnswerInput").value=answers[q.id]||""}
 $("answeredCount").textContent=`Đã trả lời: ${examQuestions.filter(isAnswered).length}`;$("progressBar").style.width=`${examQuestions.filter(isAnswered).length/examQuestions.length*100}%`;$("prevBtn").disabled=currentIndex===0;$("nextBtn").textContent=currentIndex===examQuestions.length-1?"Về câu đầu ↺":"Câu tiếp theo →";
}
$("shortAnswerInput").addEventListener("input",e=>{const q=examQuestions[currentIndex];if(q?.type==="short"){answers[q.id]=e.target.value;renderNav();$("answeredCount").textContent=`Đã trả lời: ${examQuestions.filter(isAnswered).length}`;$("progressBar").style.width=`${examQuestions.filter(isAnswered).length/examQuestions.length*100}%`}});
function renderNav(){$("questionNav").innerHTML="";examQuestions.forEach((q,i)=>{const b=document.createElement("button");b.className="nav-number"+(isAnswered(q)?" done":"")+(i===currentIndex?" active":"");b.textContent=i+1;b.onclick=()=>{saveShortInput();currentIndex=i;renderQuestion();renderNav()};$("questionNav").append(b)});$("answeredCount").textContent=`Đã trả lời: ${examQuestions.filter(isAnswered).length}`}
function saveShortInput(){const q=examQuestions[currentIndex];if(q?.type==="short")answers[q.id]=$("shortAnswerInput").value}
$("prevBtn").onclick=()=>{saveShortInput();if(currentIndex>0)currentIndex--;renderQuestion();renderNav()};
$("nextBtn").onclick=()=>{saveShortInput();currentIndex=currentIndex===examQuestions.length-1?0:currentIndex+1;renderQuestion();renderNav()};
$("backBtn").onclick=()=>{if(confirm("Thoát bài thi? Kết quả chưa được lưu.")){clearInterval(timerId);showView(homeView)}};
$("submitBtn").onclick=()=>{saveShortInput();const blank=examQuestions.filter(q=>!isAnswered(q)).length;if(confirm(`Bạn còn ${blank} câu chưa trả lời. Nộp bài?`))finishExam(false)};
function normalizeAnswer(s){return String(s??"").trim().toLocaleLowerCase("vi").replace(/\s+/g," ").replace(/[.,;]+$/g,"")}
function shortCorrect(given,expected){const a=normalizeAnswer(given),b=normalizeAnswer(expected);if(a===b)return true;const na=Number(a.replace(",",".")),nb=Number(b.replace(",","."));return a!==""&&b!==""&&Number.isFinite(na)&&Number.isFinite(nb)&&Math.abs(na-nb)<1e-9}
function gradeQuestion(q){
 const a=answers[q.id];
 if(q.type==="mc")return {earned:a===q.answer?1:0,max:1,correct:a===q.answer,detail:`Đáp án đúng: ${q.answer}`};
 if(q.type==="short"){const ok=shortCorrect(a,q.answer);return {earned:ok?1:0,max:1,correct:ok,detail:`Đáp án: ${q.answer}`}}
 let earned=0;const details=[];q.statements.forEach(s=>{const chosen=a?.[s.label]||"Chưa chọn",ok=chosen===s.answer;if(ok)earned++;details.push(`${s.label}) ${chosen} — đáp án ${s.answer}${ok?" ✓":" ✗"}`)});return {earned:earned/q.statements.length,max:1,correct:earned===q.statements.length,detail:details.join("; "),wrong: q.statements.length-earned};
}
function finishExam(auto){
 clearInterval(timerId);saveShortInput();let total=examQuestions.length,earned=0,wrong=0,blank=0;
 const grades=examQuestions.map(q=>{const g=gradeQuestion(q);earned+=g.earned;if(!isAnswered(q))blank++;if(q.type==="tf")wrong+=g.wrong||0;else if(!g.correct&&isAnswered(q))wrong++;return g});
 const score=total?Math.round(earned/total*1000)/100:0;
 $("scoreValue").textContent=score.toFixed(2).replace(/\.00$/,"");$("correctValue").textContent=`${earned.toFixed(2)}/${total}`;$("wrongValue").textContent=wrong;$("unansweredValue").textContent=blank;
 $("resultSubtitle").textContent=`${currentExamLabel} · Mã đề ${currentCode} · ${total} câu · ${auto?"Hết giờ":"Đã nộp bài"}`;
 saveHistory({date:new Date().toLocaleString("vi-VN"),file:currentExamLabel,code:currentCode,score,total});
 updateWeakStats();buildReview(grades);showView(resultView);
}
function buildReview(grades){
 $("reviewList").innerHTML="";examQuestions.forEach((q,i)=>{const g=grades[i],card=document.createElement("article");card.className="review-card";const h=document.createElement("h3");h.textContent=`Câu ${i+1} · ${q.type==="mc"?"Trắc nghiệm":q.type==="tf"?"Đúng/Sai":"Trả lời ngắn"}: ${q.text}`;card.append(h);if(q.image){const img=document.createElement("img");img.className="review-card-img";img.src=q.image;img.alt=`Hình minh họa Câu ${i+1}`;card.append(img)}const p=document.createElement("p");p.className=g.correct?"correct-text":"wrong-text";
 let your="";if(q.type==="mc")your=answers[q.id]||"Chưa trả lời";else if(q.type==="short")your=answers[q.id]||"Chưa trả lời";else your=q.statements.map(s=>`${s.label}) ${answers[q.id]?.[s.label]||"Chưa chọn"}`).join(", ");
 p.textContent=`Bạn trả lời: ${your} · ${g.correct?"Đúng":"Chưa chính xác"}`;const key=document.createElement("p");key.className="correct-text";key.textContent=g.detail;card.append(p,key);const ansBox = document.createElement("div");
ansBox.className = "review-answer-content small";
ansBox.style.marginTop = "6px";

if (q.type === "mc" && Array.isArray(q.options)) {
  const letters = ["A", "B", "C", "D"];
  const idx = typeof q.answer === "number" ? q.answer : letters.indexOf(String(q.answer || "").toUpperCase());
  const text = idx >= 0 && q.options[idx] !== undefined ? `${letters[idx]}. ${q.options[idx]}` : String(q.answer ?? "");
  ansBox.innerHTML = `<strong>Nội dung đáp án:</strong> ${escapeHtml(text)}`;
} else if (q.type === "tf" && Array.isArray(q.statements)) {
  ansBox.innerHTML = q.statements.map((s, idx) => {
    const lbl = s.label || ["a", "b", "c", "d"][idx] || "";
    const stmt = s.text || s.content || s.label || "";
    const val = Array.isArray(q.answer) ? q.answer[idx] : (q.answer?.[lbl] ?? s.answer);
    const flag = val === true || val === "Đúng" || val === "true" ? "Đúng" : "Sai";
    return `<div style="margin-top:3px;"><strong>${escapeHtml(lbl)})</strong> ${escapeHtml(String(stmt))} — <em>Đáp án: <strong>${flag}</strong></em></div>`;
  }).join("");
} else if (q.answer !== undefined) {
  ansBox.innerHTML = `<strong>Nội dung đáp án:</strong> ${escapeHtml(String(q.answer))}`;
}

card.appendChild(ansBox);if(q.explanation){const ex=document.createElement("p");ex.className="explanation";ex.textContent="Giải thích: "+q.explanation;card.append(ex)}$("reviewList").append(card)});
}
$("reviewBtn").onclick=()=>{$("reviewList").classList.toggle("hidden");$("reviewBtn").textContent=$("reviewList").classList.contains("hidden")?"Xem đáp án và giải thích":"Ẩn phần đáp án"};
$("retryBtn").onclick=()=>showView(homeView);
function getHistory(){try{return JSON.parse(localStorage.getItem("qm2_history")||"[]")}catch{return []}}
function saveHistory(x){const h=getHistory();h.unshift(x);localStorage.setItem("qm2_history",JSON.stringify(h.slice(0,30)));renderHistory()}
function renderHistory(){const h=getHistory();$("historyList").innerHTML="";if(!h.length){$("historyList").innerHTML='<p class="muted">Chưa có lần thi nào.</p>';return}h.slice(0,8).forEach(x=>{const r=document.createElement("div");r.className="history-item";const l=document.createElement("span");l.textContent=`${x.date} · Mã ${x.code} · ${x.file}`;const v=document.createElement("strong");v.textContent=x.score+"/10";r.append(l,v);$("historyList").append(r)})}
function getStats(){try{return JSON.parse(localStorage.getItem("qm2_weak")||"{}")}catch{return {}}}
function updateWeakStats(){const stats=getStats();examQuestions.forEach(q=>{const g=gradeQuestion(q),key=q.text.slice(0,180);if(!stats[key])stats[key]={text:key,attempts:0,wrong:0};stats[key].attempts++;if(!g.correct)stats[key].wrong++});localStorage.setItem("qm2_weak",JSON.stringify(stats));renderWeak()}
function renderWeak(){const stats=Object.values(getStats()).filter(x=>x.wrong>0).sort((a,b)=>b.wrong-a.wrong||b.attempts-a.attempts).slice(0,6);$("weakList").innerHTML="";if(!stats.length){$("weakList").innerHTML='<p class="muted">Chưa có dữ liệu câu sai.</p>';return}stats.forEach(s=>{const r=document.createElement("div");r.className="history-item";const t=document.createElement("span");t.textContent=s.text;const v=document.createElement("strong");v.textContent=`Sai ${s.wrong}/${s.attempts}`;r.append(t,v);$("weakList").append(r)})}
$("clearHistoryBtn").onclick=()=>{if(confirm("Xóa lịch sử thi?")){localStorage.removeItem("qm2_history");renderHistory()}};
$("clearStatsBtn").onclick=()=>{if(confirm("Xóa thống kê câu thường sai?")){localStorage.removeItem("qm2_weak");renderWeak()}};

(async()=>{
 renderHistory();renderWeak();
 await migrateLegacyLocalStorageIfNeeded();
 await reloadBanksAndRender();
})();const FIREBASE_DB_URL = "https://quizmaster-da7f5-default-rtdb.firebaseio.com";

async function publishBankToCloud(bankRecord) {
 if (!FIREBASE_DB_URL || FIREBASE_DB_URL.includes("URL-DATABASE-CUA-BAN")) return;
 const safeId = encodeURIComponent(bankRecord.id);
 const res = await fetch(`${FIREBASE_DB_URL}/exams/${safeId}.json`, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(bankRecord)
 });
 if (!res.ok) throw new Error("Không đẩy được đề lên cloud.");
}

async function fetchCloudExams() {
 const listEl = $("cloudExamList");
 if (!listEl) return;
 if (!FIREBASE_DB_URL || FIREBASE_DB_URL.includes("URL-DATABASE-CUA-BAN")) {
  listEl.innerHTML = '<p class="muted small">Chưa cấu hình FIREBASE_DB_URL.</p>';
  return;
 }
 try {
  const res = await fetch(`${FIREBASE_DB_URL}/exams.json`, { cache: "no-store" });
  if (!res.ok) throw new Error("Lỗi tải danh sách đề.");
  const raw = await res.json();
  const items = raw ? Object.values(raw).filter(x => Array.isArray(x.questions) && x.questions.length) : [];
  items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  if (!items.length) {
   listEl.innerHTML = '<p class="muted small">Chưa có đề nào được xuất bản lên web.</p>';
   return;
  }
  listEl.innerHTML = "";
  items.forEach(item => {
   const div = document.createElement("div");
   div.className = "bank-item";
   div.innerHTML = `
    <div>
     <span class="bank-subject-pill">${escapeHtml(item.subject || "Tổng hợp")}</span>
     <div class="bank-item-title">${escapeHtml(item.topic || "Đề thi")}</div>
    </div>
    <div class="bank-item-meta">${item.questions.length} câu · Cập nhật ${escapeHtml(item.updatedAt || "")}</div>
    <div class="bank-item-actions">
     <button class="bank-act-btn primary" type="button" data-cloud-start="${escapeHtml(item.id)}">Làm bài ngay →</button>
    </div>
   `;
   div.querySelector("[data-cloud-start]").addEventListener("click", () => {
    const validQs = item.questions.filter(q => keyComplete(q));
    if (!validQs.length) { toast("Đề này chưa có câu nào đủ đáp án đúng."); return; }
    startExam({ code: "CLOUD", questions: makeSet("CLOUD", validQs, "all", true, true) });
    $("examCode").textContent = `${item.subject || ""} · ${item.topic || "Đề thi"}`;
   });
   listEl.append(div);
  });
 } catch (e) {
  listEl.innerHTML = '<p class="muted small">Không tải được danh sách đề từ cloud.</p>';
 }
}setTimeout(fetchCloudExams, 300);
$("refreshCloudExamsBtn")?.addEventListener("click", fetchCloudExams);
})();
