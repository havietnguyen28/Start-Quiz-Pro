// =======================
// BIẾN TOÀN CỤC
// =======================

let exams = JSON.parse(localStorage.getItem("hkico_exams")) || [];
let leaderboard = JSON.parse(localStorage.getItem("hkico_leaderboard")) || [];

let currentExamId = null;
let currentExam = null;

let quizIndex = 0;
let score = 0;
let startTime = null;

// =======================
// BỘ CÂU HỎI MẪU
// =======================

const sampleQuestions = [
  {
    question: "Scratch thuộc loại phần mềm gì?",
    answers: ["Soạn thảo văn bản", "Lập trình", "Thiết kế ảnh", "Lướt web"],
    correct: 1
  },
  {
    question: "Khối lệnh di chuyển trong Scratch có màu gì?",
    answers: ["Xanh dương", "Tím", "Vàng", "Đỏ"],
    correct: 0
  },
  {
    question: "Lệnh 'repeat' dùng để làm gì?",
    answers: ["Rẽ trái", "Lặp lại", "Dừng lại", "Phát nhạc"],
    correct: 1
  },
  {
    question: "Trục X trong Scratch là gì?",
    answers: ["Trục dọc", "Trục ngang", "Góc quay", "Âm thanh"],
    correct: 1
  }
];

// =======================
// LƯU & LOAD
// =======================

function saveData() {
  localStorage.setItem("hkico_exams", JSON.stringify(exams));
  localStorage.setItem("hkico_leaderboard", JSON.stringify(leaderboard));
}

// =======================
// CHUYỂN VIEW
// =======================

function showView(id) {
  document.querySelectorAll(".view").forEach(v => {
    v.classList.add("hidden");
  });
  document.getElementById(id).classList.remove("hidden");
}

// =======================
// TRANG CHÍNH
// =======================

function goHome() {
  showView("home");
  renderExamSelect();
}

function openManager() {
  showView("manager");
  renderExamList();
}

// =======================
// TẠO ĐỀ
// =======================

function createEmptyExam() {
  const name = document.getElementById("newExamName").value.trim();
  const creator = document.getElementById("creatorName").value.trim();
  const desc = document.getElementById("examDescription").value.trim();

  if (!name) return alert("Nhập tên đề!");

  const exam = {
    id: Date.now(),
    name,
    creator,
    desc,
    questions: []
  };

  exams.push(exam);
  saveData();
  renderExamList();
}

function createExamFromBank() {
  createEmptyExam();
  const count = parseInt(document.getElementById("questionCount").value);

  const exam = exams[exams.length - 1];
  const shuffled = [...sampleQuestions].sort(() => 0.5 - Math.random());
  exam.questions = shuffled.slice(0, count);

  saveData();
  renderExamList();
}

// =======================
// DANH SÁCH ĐỀ
// =======================

function renderExamList() {
  const container = document.getElementById("examList");
  container.innerHTML = "";

  if (exams.length === 0) {
    container.innerHTML = `<div class="empty-state">Chưa có đề nào</div>`;
    return;
  }

  exams.forEach(exam => {
    container.innerHTML += `
      <div class="exam-item">
        <div class="exam-item-header">
          <strong>${exam.name}</strong>
          <div>
            <button onclick="editExam(${exam.id})">Chỉnh sửa</button>
            <button onclick="deleteExam(${exam.id})">Xóa</button>
          </div>
        </div>
        <div class="meta-row">
          <span class="tag">${exam.questions.length} câu</span>
          <span class="tag">${exam.creator || "Chưa có người tạo"}</span>
        </div>
      </div>
    `;
  });
}

function deleteExam(id) {
  exams = exams.filter(e => e.id !== id);
  saveData();
  renderExamList();
}

// =======================
// CHỈNH SỬA ĐỀ
// =======================

function editExam(id) {
  currentExamId = id;
  currentExam = exams.find(e => e.id === id);

  document.getElementById("editExamName").value = currentExam.name;
  document.getElementById("editCreatorName").value = currentExam.creator;
  document.getElementById("editExamDescription").value = currentExam.desc;

  renderQuestions();
  showView("editor");
}

function saveExamMeta() {
  currentExam.name = document.getElementById("editExamName").value;
  currentExam.creator = document.getElementById("editCreatorName").value;
  currentExam.desc = document.getElementById("editExamDescription").value;
  saveData();
  alert("Đã lưu!");
}

function renderQuestions() {
  const container = document.getElementById("questionList");
  container.innerHTML = "";
  document.getElementById("questionCounter").innerText =
    currentExam.questions.length + " câu hỏi";

  currentExam.questions.forEach((q, index) => {
    container.innerHTML += `
      <div class="question-item">
        <div class="question-item-header">
          <strong>Câu ${index + 1}</strong>
          <button onclick="deleteQuestion(${index})">Xóa</button>
        </div>
        <p>${q.question}</p>
      </div>
    `;
  });
}

function deleteQuestion(index) {
  currentExam.questions.splice(index, 1);
  saveData();
  renderQuestions();
}

function addQuestionToCurrentExam() {
  const q = document.getElementById("newQ").value.trim();
  const answers = [
    a0.value,
    a1.value,
    a2.value,
    a3.value
  ];
  const correct = parseInt(document.getElementById("newCorrect").value);

  if (!q) return alert("Nhập câu hỏi!");

  currentExam.questions.push({ question: q, answers, correct });
  saveData();
  renderQuestions();
  clearQuestionForm();
}

function clearQuestionForm() {
  document.getElementById("newQ").value = "";
  a0.value = "";
  a1.value = "";
  a2.value = "";
  a3.value = "";
}

// =======================
// LÀM BÀI
// =======================

function startQuiz() {
  const student = document.getElementById("studentName").value.trim();
  const examId = document.getElementById("examSelect").value;

  if (!student) return alert("Nhập tên học sinh!");

  currentExam = exams.find(e => e.id == examId);
  if (!currentExam || currentExam.questions.length === 0)
    return alert("Đề chưa có câu hỏi!");

  quizIndex = 0;
  score = 0;
  startTime = Date.now();

  document.getElementById("displayName").innerText = student;
  showView("quiz");
  loadQuestion();
}

function loadQuestion() {
  const q = currentExam.questions[quizIndex];
  document.getElementById("questionNumber").innerText =
    "Câu " + (quizIndex + 1);
  document.getElementById("questionText").innerText = q.question;

  const container = document.getElementById("answers");
  container.innerHTML = "";

  q.answers.forEach((ans, i) => {
    container.innerHTML += `
      <button class="answerBtn" onclick="selectAnswer(${i})">${ans}</button>
    `;
  });

  document.getElementById("nextBtn").disabled = true;
  updateProgress();
}

function selectAnswer(i) {
  const q = currentExam.questions[quizIndex];
  const buttons = document.querySelectorAll(".answerBtn");

  buttons.forEach(btn => btn.disabled = true);

  if (i === q.correct) {
    buttons[i].classList.add("correct");
    score++;
  } else {
    buttons[i].classList.add("wrong");
    buttons[q.correct].classList.add("correct");
  }

  document.getElementById("nextBtn").disabled = false;
}

function nextQuestion() {
  quizIndex++;
  if (quizIndex >= currentExam.questions.length) {
    finishQuiz();
  } else {
    loadQuestion();
  }
}

function updateProgress() {
  const percent =
    ((quizIndex) / currentExam.questions.length) * 100;
  document.getElementById("progressBar").style.width = percent + "%";
  document.getElementById("progressText").innerText =
    quizIndex + "/" + currentExam.questions.length;
  document.getElementById("progressPercent").innerText =
    Math.round(percent) + "%";
}

function finishQuiz() {
  const time = Math.floor((Date.now() - startTime) / 1000);
  const student = document.getElementById("studentName").value;

  leaderboard.push({
    name: student,
    exam: currentExam.name,
    score,
    total: currentExam.questions.length,
    time
  });

  leaderboard.sort((a, b) =>
    b.score - a.score || a.time - b.time
  );

  saveData();

  document.getElementById("resultContent").innerHTML = `
    <div class="result-card">
      <strong>Học sinh</strong>${student}
    </div>
    <div class="result-card">
      <strong>Điểm</strong>${score}/${currentExam.questions.length}
    </div>
    <div class="result-card">
      <strong>Thời gian</strong>${time}s
    </div>
  `;

  showView("result");
}

// =======================
// LEADERBOARD
// =======================

function showLeaderboard() {
  showView("leaderboard");
  const container = document.getElementById("leaderboardList");
  container.innerHTML = "";

  if (leaderboard.length === 0) {
    container.innerHTML = `<div class="empty-state">Chưa có dữ liệu</div>`;
    return;
  }

  leaderboard.forEach((item, i) => {
    container.innerHTML += `
      <div class="leaderboard-item">
        <strong>#${i + 1} - ${item.name}</strong>
        <div>${item.exam}</div>
        <div>${item.score}/${item.total} - ${item.time}s</div>
      </div>
    `;
  });
}

function clearLeaderboard() {
  leaderboard = [];
  saveData();
  showLeaderboard();
}

// =======================
// SELECT TRANG CHÍNH
// =======================

function renderExamSelect() {
  const select = document.getElementById("examSelect");
  select.innerHTML = "";

  exams.forEach(exam => {
    select.innerHTML += `
      <option value="${exam.id}">${exam.name}</option>
    `;
  });
}

renderExamSelect();