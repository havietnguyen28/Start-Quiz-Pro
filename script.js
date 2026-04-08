// ================= NGÂN HÀNG CÂU HỎI MẪU =================
const questionBank = [
{question:"Scratch dùng để làm gì?",answers:["Soạn văn","Lập trình","Vẽ 3D","Chỉnh ảnh"],correct:1},
{question:"1 byte bằng bao nhiêu bit?",answers:["4","8","16","32"],correct:1},
{question:"Khối lệnh lặp dùng để?",answers:["Chạy nhiều lần","Dừng","Âm thanh","Vẽ"],correct:0},
{question:"Biến dùng để?",answers:["Lưu dữ liệu","Xóa file","Tắt máy","In giấy"],correct:0},
{question:"Khối màu xanh dương là?",answers:["Chuyển động","Âm thanh","Điều khiển","Sự kiện"],correct:0}
];

// ================= BIẾN =================
let currentExam=[];
let currentIndex=0;
let score=0;
let studentName="";
let startTime;

// ================= LOAD =================
window.onload=()=>{
if(!localStorage.getItem("exams")){
localStorage.setItem("exams","[]");
}
loadExamSelect();
loadExamList();
};

// ================= TẠO ĐỀ =================
function createExam(){
let name=document.getElementById("newExamName").value.trim();
let count=parseInt(document.getElementById("questionCount").value);

if(!name){alert("Nhập tên đề");return;}

let shuffled=[...questionBank].sort(()=>0.5-Math.random());
let selected=shuffled.slice(0,count);

let exams=JSON.parse(localStorage.getItem("exams"));
exams.push({name,questions:selected});
localStorage.setItem("exams",JSON.stringify(exams));

alert("Tạo đề thành công!");
loadExamSelect();
loadExamList();
}

// ================= LOAD SELECT =================
function loadExamSelect(){
let exams=JSON.parse(localStorage.getItem("exams"));
let select=document.getElementById("examSelect");
select.innerHTML="";

if(exams.length===0){
select.innerHTML="<option>Chưa có đề</option>";
return;
}

exams.forEach((e,i)=>{
select.innerHTML+=`<option value="${i}">${e.name} (${e.questions.length} câu)</option>`;
});
}

// ================= LOAD DANH SÁCH ĐỀ =================
function loadExamList(){
let exams=JSON.parse(localStorage.getItem("exams"));
let html="";

exams.forEach((e,i)=>{
html+=`
<div style="margin-bottom:10px;border-bottom:1px solid #ccc;padding:5px">
<b>${e.name}</b> (${e.questions.length} câu)
<br>
<button onclick="viewExam(${i})">Xem</button>
<button onclick="deleteExam(${i})">Xóa đề</button>
</div>
`;
});
document.getElementById("examList").innerHTML=html;
}

// ================= XÓA ĐỀ =================
function deleteExam(index){
if(!confirm("Bạn chắc chắn muốn xóa đề?")) return;

let exams=JSON.parse(localStorage.getItem("exams"));
exams.splice(index,1);
localStorage.setItem("exams",JSON.stringify(exams));

loadExamSelect();
loadExamList();
}

// ================= XEM & CHỈNH SỬA =================
function viewExam(index){
let exams=JSON.parse(localStorage.getItem("exams"));
let exam=exams[index];

let html=`<h3>${exam.name}</h3>`;

exam.questions.forEach((q,i)=>{
html+=`
<div style="border:1px solid #ccc;padding:5px;margin:5px 0">
<input value="${q.question}" 
onchange="editQuestion(${index},${i},this.value)">
<br>
${q.answers.map((a,ai)=>`
<input value="${a}" 
onchange="editAnswer(${index},${i},${ai},this.value)">
`).join("")}
<br>
Đáp án đúng:
<select onchange="editCorrect(${index},${i},this.value)">
${[0,1,2,3].map(n=>`
<option value="${n}" ${q.correct==n?"selected":""}>${n+1}</option>
`).join("")}
</select>
<button onclick="deleteQuestion(${index},${i})">Xóa câu</button>
</div>
`;
});

html+=`
<h4>Thêm câu hỏi mới</h4>
<input id="newQ" placeholder="Nội dung câu hỏi">
<input id="a0" placeholder="Đáp án 1">
<input id="a1" placeholder="Đáp án 2">
<input id="a2" placeholder="Đáp án 3">
<input id="a3" placeholder="Đáp án 4">
<select id="newCorrect">
<option value="0">Đáp án 1</option>
<option value="1">Đáp án 2</option>
<option value="2">Đáp án 3</option>
<option value="3">Đáp án 4</option>
</select>
<button onclick="addQuestion(${index})">Thêm câu</button>
<br><br>
<button onclick="loadExamList()">Quay lại</button>
`;

document.getElementById("examList").innerHTML=html;
}

// ================= CHỈNH =================
function editQuestion(examIndex,qIndex,value){
let exams=JSON.parse(localStorage.getItem("exams"));
exams[examIndex].questions[qIndex].question=value;
localStorage.setItem("exams",JSON.stringify(exams));
}

function editAnswer(examIndex,qIndex,aIndex,value){
let exams=JSON.parse(localStorage.getItem("exams"));
exams[examIndex].questions[qIndex].answers[aIndex]=value;
localStorage.setItem("exams",JSON.stringify(exams));
}

function editCorrect(examIndex,qIndex,value){
let exams=JSON.parse(localStorage.getItem("exams"));
exams[examIndex].questions[qIndex].correct=parseInt(value);
localStorage.setItem("exams",JSON.stringify(exams));
}

// ================= THÊM CÂU =================
function addQuestion(examIndex){
let question=document.getElementById("newQ").value;
let answers=[
document.getElementById("a0").value,
document.getElementById("a1").value,
document.getElementById("a2").value,
document.getElementById("a3").value
];
let correct=parseInt(document.getElementById("newCorrect").value);

if(!question||answers.includes("")){
alert("Nhập đầy đủ nội dung");
return;
}

let exams=JSON.parse(localStorage.getItem("exams"));
exams[examIndex].questions.push({question,answers,correct});
localStorage.setItem("exams",JSON.stringify(exams));

viewExam(examIndex);
loadExamSelect();
}

// ================= XÓA CÂU =================
function deleteQuestion(examIndex,qIndex){
if(!confirm("Xóa câu này?")) return;

let exams=JSON.parse(localStorage.getItem("exams"));
exams[examIndex].questions.splice(qIndex,1);
localStorage.setItem("exams",JSON.stringify(exams));

viewExam(examIndex);
loadExamSelect();
}

// ================= BẮT ĐẦU =================
function startQuiz(){
let exams=JSON.parse(localStorage.getItem("exams"));
if(exams.length===0){alert("Chưa có đề!");return;}

studentName=document.getElementById("studentName").value.trim();
if(!studentName){alert("Nhập tên học sinh");return;}

let index=document.getElementById("examSelect").value;
currentExam=exams[index].questions;

if(currentExam.length===0){
alert("Đề này chưa có câu hỏi!");
return;
}

currentIndex=0;
score=0;
startTime=new Date();

show("quiz");
document.getElementById("displayName").innerText=studentName;
loadQuestion();
}

// ================= QUIZ =================
function loadQuestion(){
let q=currentExam[currentIndex];
document.getElementById("questionText").innerText=q.question;
document.getElementById("progressText").innerText=
`${currentIndex+1}/${currentExam.length}`;

document.getElementById("progressBar").style.width=
(currentIndex/currentExam.length*100)+"%";

let html="";
q.answers.forEach((a,i)=>{
html+=`<button class="answerBtn" onclick="selectAnswer(${i})">${a}</button>`;
});
document.getElementById("answers").innerHTML=html;
}

function selectAnswer(i){
let q=currentExam[currentIndex];
let buttons=document.querySelectorAll(".answerBtn");

if(i===q.correct){
score++;
buttons[i].classList.add("correct");
}else{
buttons[i].classList.add("wrong");
buttons[q.correct].classList.add("correct");
}
buttons.forEach(b=>b.disabled=true);
}

function nextQuestion(){
currentIndex++;
if(currentIndex>=currentExam.length){
showResult();
}else{
loadQuestion();
}
}

// ================= KẾT QUẢ =================
function showResult(){
let time=Math.floor((new Date()-startTime)/1000);
let finalScore=(score/currentExam.length*10).toFixed(1);

let comment="";
if(finalScore>=9) comment="Xuất sắc";
else if(finalScore>=7) comment="Tốt";
else if(finalScore>=5) comment="Cần cố gắng";
else comment="Ôn lại thêm nhé";

document.getElementById("resultContent").innerHTML=`
<p><b>Học sinh:</b> ${studentName}</p>
<p><b>Số câu đúng:</b> ${score}/${currentExam.length}</p>
<p><b>Điểm:</b> ${finalScore}/10</p>
<p><b>Nhận xét:</b> ${comment}</p>
<p><b>Thời gian:</b> ${time}s</p>
`;

saveResult(studentName,finalScore,time);
show("result");
}

// ================= BXH =================
function saveResult(name,score,time){
let data=JSON.parse(localStorage.getItem("leaderboard"))||[];
data.push({name,score:parseFloat(score),time});
localStorage.setItem("leaderboard",JSON.stringify(data));
}

function showLeaderboard(){
let data=JSON.parse(localStorage.getItem("leaderboard"))||[];
data.sort((a,b)=>{
if(b.score===a.score) return a.time-b.time;
return b.score-a.score;
});
let html="";
data.forEach(d=>{
html+=`<div>${d.name} - ${d.score} điểm - ${d.time}s</div>`;
});
document.getElementById("leaderboardList").innerHTML=html;
show("leaderboard");
}

function clearLeaderboard(){
localStorage.removeItem("leaderboard");
showLeaderboard();
}

// ================= UI =================
function show(id){
document.querySelectorAll(".card").forEach(c=>c.classList.add("hidden"));
document.getElementById(id).classList.remove("hidden");
}

function goHome(){show("home");}
function openManager(){show("manager");loadExamList();}