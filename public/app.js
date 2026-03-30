const formationRows = [
  [{ key: "GK", label: "Goalkeeper" }],
  [
    { key: "RB", label: "Right Back" },
    { key: "RCB", label: "Center Back" },
    { key: "LCB", label: "Center Back" },
    { key: "LB", label: "Left Back" }
  ],
  [
    { key: "RM", label: "Right Mid" },
    { key: "RCM", label: "Center Mid" },
    { key: "LCM", label: "Center Mid" },
    { key: "LM", label: "Left Mid" }
  ],
  [
    { key: "RST", label: "Striker" },
    { key: "LST", label: "Striker" }
  ]
];

const slotToFieldKey = {
  1: "GK",
  2: "RB",
  3: "RCB",
  4: "LCB",
  5: "LB",
  6: "RM",
  7: "RCM",
  8: "LCM",
  9: "LM",
  10: "RST",
  11: "LST"
};

const state = {
  playerName: "",
  selectedSeason: "",
  teams: {},
  scoreboard: [],
  activeRound: false
};

const gameForm = document.querySelector("#game-form");
const playerNameInput = document.querySelector("#player-name");
const seasonSelect = document.querySelector("#season-select");
const startRoundButton = document.querySelector("#start-round");
const submitRoundButton = document.querySelector("#submit-round");
const pitch = document.querySelector("#pitch");
const leaderboard = document.querySelector("#leaderboard");
const roundSummary = document.querySelector("#round-summary");

function normalizeName(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’.]/g, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function buildPitch() {
  pitch.innerHTML = `
    <div class="center-circle"></div>
    <div class="penalty-top"></div>
    <div class="penalty-bottom"></div>
    <div class="goal-top"></div>
    <div class="goal-bottom"></div>
  `;

  const formationLayer = document.createElement("div");
  formationLayer.className = "formation-layer";

  formationRows.forEach((row, index) => {
    const rowElement = document.createElement("div");
    rowElement.className = `line-row ${
      index === 0 ? "row-gk" : index === 1 ? "row-defense" : index === 2 ? "row-midfield" : "row-attack"
    }`;

    row.forEach((position) => {
      const wrapper = document.createElement("label");
      wrapper.className = "position-card";
      wrapper.dataset.position = position.key;
      wrapper.innerHTML = `
        <span>${position.label}</span>
        <input type="text" data-position="${position.key}" placeholder="${position.key}" disabled />
        <small></small>
      `;
      rowElement.appendChild(wrapper);
    });

    formationLayer.appendChild(rowElement);
  });

  pitch.appendChild(formationLayer);
}

function populateSeasonOptions() {
  const seasons = Object.keys(state.teams);
  seasonSelect.innerHTML = [
    '<option value="">Choose a season</option>',
    ...seasons.map((season) => `<option value="${season}">Manchester United ${season}</option>`)
  ].join("");
}

function renderLeaderboard() {
  if (!state.scoreboard.length) {
    leaderboard.innerHTML = '<p class="empty-state">No scores yet. First round wins the board.</p>';
    return;
  }

  leaderboard.innerHTML = state.scoreboard
    .map(
      (player, index) => `
        <article class="leaderboard-card">
          <div class="leaderboard-header">
            <strong>#${index + 1} ${player.name}</strong>
            <span>${player.totalScore} pts</span>
          </div>
          <div class="leaderboard-meta">
            <span>Best round: ${player.bestRound}</span>
            <span>Games: ${player.gamesPlayed}</span>
          </div>
          <div class="leaderboard-meta">
            <span>Last season: ${player.lastSeason}</span>
            <span>${new Date(player.updatedAt).toLocaleDateString()}</span>
          </div>
        </article>
      `
    )
    .join("");
}

function getAnswerMap(season) {
  const entries = state.teams[season] || [];
  return entries.reduce((accumulator, item) => {
    accumulator[slotToFieldKey[item.slot]] = item.player;
    return accumulator;
  }, {});
}

function startRound() {
  state.playerName = playerNameInput.value.trim();
  state.selectedSeason = seasonSelect.value;

  if (!state.playerName || !state.selectedSeason) {
    window.alert("Enter your name and choose a season first.");
    return;
  }

  roundSummary.classList.add("hidden");
  roundSummary.innerHTML = "";
  state.activeRound = true;
  pitch.classList.remove("disabled");
  submitRoundButton.disabled = false;

  document.querySelectorAll(".position-card").forEach((card) => {
    const input = card.querySelector("input");
    const hint = card.querySelector("small");
    card.classList.remove("correct", "wrong");
    input.disabled = false;
    input.value = "";
    hint.textContent = "";
  });
}

async function submitRound(event) {
  event.preventDefault();

  if (!state.activeRound) {
    return;
  }

  const answers = getAnswerMap(state.selectedSeason);
  let roundScore = 0;

  document.querySelectorAll(".position-card").forEach((card) => {
    const position = card.dataset.position;
    const input = card.querySelector("input");
    const hint = card.querySelector("small");
    const guessed = input.value;
    const expected = answers[position];
    const isCorrect = normalizeName(guessed) === normalizeName(expected || "");

    card.classList.toggle("correct", isCorrect);
    card.classList.toggle("wrong", !isCorrect);
    hint.textContent = isCorrect ? "Correct" : `Answer: ${expected}`;
    input.disabled = true;

    if (isCorrect) {
      roundScore += 1;
    }
  });

  state.activeRound = false;
  submitRoundButton.disabled = true;
  pitch.classList.add("disabled");

  const response = await fetch("/api/scores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerName: state.playerName,
      season: state.selectedSeason,
      roundScore
    })
  });

  const payload = await response.json();

  if (!response.ok) {
    window.alert(payload.error || "Could not save score.");
    return;
  }

  state.scoreboard = payload.players;
  renderLeaderboard();

  roundSummary.classList.remove("hidden");
  roundSummary.innerHTML = `
    <strong>${roundScore} / 11</strong>
    <p>${state.playerName}, your ${state.selectedSeason} round has been saved to the leaderboard.</p>
  `;
}

async function loadApp() {
  buildPitch();

  const [gameResponse, scoresResponse] = await Promise.all([
    fetch("/api/game-data"),
    fetch("/api/scores")
  ]);

  const gamePayload = await gameResponse.json();
  const scoresPayload = await scoresResponse.json();

  state.teams = gamePayload.teams || {};
  state.scoreboard = scoresPayload.players || [];

  populateSeasonOptions();
  renderLeaderboard();
}

startRoundButton.addEventListener("click", startRound);
gameForm.addEventListener("submit", submitRound);
loadApp();
