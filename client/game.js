// Состояние клиента
const state = {
  ws: null,
  playerId: null,
  playerName: '',
  players: [],
  bullets: [],
  obstacles: [],
  gameStarted: false,
  keys: {},
  mouse: { x: 0, y: 0 },
  canvasWidth: 1200,
  canvasHeight: 800,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  colors: [
    '#ff6b6b',
    '#4ecdc4',
    '#45b7d1',
    '#f9ca24'
  ],
  moveInterval: null,
  lastMoveTime: 0
};

// DOM элементы
const loginScreen = document.getElementById('loginScreen');
const lobbyScreen = document.getElementById('lobbyScreen');
const gameScreen = document.getElementById('gameScreen');
const winnerScreen = document.getElementById('winnerScreen');
const playerNameInput = document.getElementById('playerName');
const joinBtn = document.getElementById('joinBtn');
const startVoteBtn = document.getElementById('startVoteBtn');
const newGameBtn = document.getElementById('newGameBtn');
const playerList = document.getElementById('playerList');
const scoreBoard = document.getElementById('scoreBoard');
const error = document.getElementById('error');
const voteStatus = document.getElementById('voteStatus');
const newGameVoteStatus = document.getElementById('newGameVoteStatus');
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// Установка размеров canvas
function resizeCanvas() {
  const maxWidth = window.innerWidth - 20;
  const maxHeight = window.innerHeight - 80;
  
  const scaleX = maxWidth / state.canvasWidth;
  const scaleY = maxHeight / state.canvasHeight;
  state.scale = Math.min(scaleX, scaleY, 1);
  
  canvas.width = state.canvasWidth;
  canvas.height = state.canvasHeight;
  canvas.style.width = (state.canvasWidth * state.scale) + 'px';
  canvas.style.height = (state.canvasHeight * state.scale) + 'px';
  
  state.offsetX = (window.innerWidth - state.canvasWidth * state.scale) / 2;
  state.offsetY = 80 + (maxHeight - state.canvasHeight * state.scale) / 2;
}

resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// Подключение к серверу
function connect() {
  state.playerName = playerNameInput.value.trim() || 'Игрок';
  
  // Определяем URL для WebSocket
  const wsUrl = window.location.origin.replace('http', 'ws');
  
  state.ws = new WebSocket(wsUrl);
  
  state.ws.onopen = () => {
    console.log('Подключено к серверу');
    state.ws.send(JSON.stringify({
      type: 'join',
      name: state.playerName
    }));
  };
  
  state.ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    handleMessage(data);
  };
  
  state.ws.onclose = () => {
    console.log('Отключено от сервера');
    if (state.gameStarted) {
      location.reload();
    }
  };
}

// Обработка сообщений от сервера
function handleMessage(data) {
  switch (data.type) {
    case 'joined':
      state.playerId = data.playerId;
      state.players = data.players;
      showLobby();
      updatePlayerList();
      break;
      
    case 'playerJoined':
    case 'playerLeft':
      state.players = data.players;
      updatePlayerList();
      if (state.gameStarted) {
        updateScoreBoard();
      }
      break;
      
    case 'lobbyFull':
      error.textContent = 'Лобби заполнено!';
      break;
      
    case 'voteUpdate':
      voteStatus.textContent = `Голосов: ${data.votes} из ${data.needed}`;
      break;
      
    case 'roundStart':
      state.obstacles = data.obstacles;
      state.players = data.players;
      state.bullets = [];
      state.gameStarted = true;
      showGame();
      updateScoreBoard();
      break;
      
    case 'gameUpdate':
      state.bullets = data.bullets;
      state.players = data.players;
      updateScoreBoard();
      break;
      
    case 'playerHit':
      const player = state.players.find(p => p.id === data.playerId);
      if (player) {
        player.lives = data.lives;
        player.alive = data.alive;
      }
      break;
      
    case 'roundEnd':
      state.players = data.players;
      showRoundEnd(data);
      break;
      
    case 'roundVoteRequest':
      state.players = data.players;
      // Автоматическое голосование за новый раунд
      setTimeout(() => {
        state.ws.send(JSON.stringify({ type: 'voteStart' }));
      }, 1000);
      break;
      
    case 'gameEnd':
      state.players = data.players;
      showWinnerScreen(data);
      break;
      
    case 'newGameStarted':
      state.players = data.players;
      state.gameStarted = false;
      showLobby();
      updatePlayerList();
      break;
  }
}

// Показать лобби
function showLobby() {
  loginScreen.classList.add('hidden');
  lobbyScreen.classList.remove('hidden');
  gameScreen.classList.add('hidden');
  winnerScreen.classList.add('hidden');
  voteStatus.textContent = '';
}

// Показать игру
function showGame() {
  loginScreen.classList.add('hidden');
  lobbyScreen.classList.add('hidden');
  gameScreen.classList.remove('hidden');
  winnerScreen.classList.add('hidden');
  startGameLoop();
}

// Показать победителя раунда
function showRoundEnd(data) {
  // Временное уведомление
  const notification = document.getElementById('voteNotification');
  notification.classList.remove('hidden');
  notification.querySelector('p').textContent = 
    `${data.winnerName} выигрывает раунд! Счёт: ${data.score}/${3}`;
  
  setTimeout(() => {
    notification.classList.add('hidden');
  }, 2000);
}

// Показать победный экран
function showWinnerScreen(data) {
  loginScreen.classList.add('hidden');
  lobbyScreen.classList.add('hidden');
  gameScreen.classList.add('hidden');
  winnerScreen.classList.remove('hidden');
  
  const winner = state.players.find(p => p.id === data.winnerId);
  const winnerInfo = document.getElementById('winnerInfo');
  const finalScores = document.getElementById('finalScores');
  
  winnerInfo.innerHTML = `
    <div class="winner-avatar">${winner.name.charAt(0).toUpperCase()}</div>
    <div class="winner-name">${winner.name} 👑</div>
  `;
  
  // Сортировка игроков по очкам
  const sortedPlayers = [...state.players].sort((a, b) => b.score - a.score);
  
  finalScores.innerHTML = sortedPlayers.map((player, index) => {
    const rank = index === 0 ? '👑' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}`;
    const isWinner = player.id === data.winnerId;
    return `
      <div class="final-score-item ${isWinner ? 'winner' : ''}">
        <span class="rank">${rank}</span>
        <span class="name">${player.name}</span>
        <span class="final-score">${player.score} очков</span>
      </div>
    `;
  }).join('');
  
  newGameVoteStatus.textContent = '';
}

// Обновить список игроков в лобби
function updatePlayerList() {
  playerList.innerHTML = state.players.map((player, index) => `
    <div class="player-item">
      <div class="player-avatar" style="background: ${state.colors[index % state.colors.length]}">
        ${player.name.charAt(0).toUpperCase()}
      </div>
      <span class="player-name">${player.name}</span>
      ${player.isPreviousWinner ? '<span class="crown">👑</span>' : ''}
    </div>
  `).join('');
}

// Обновить таблицу счёта
function updateScoreBoard() {
  scoreBoard.innerHTML = state.players.map((player, index) => `
    <div class="score-item" style="border-left: 4px solid ${state.colors[index % state.colors.length]}">
      ${player.name}
      ${player.isPreviousWinner ? '<span class="crown">👑</span>' : ''}
      <span class="lives">${'❤️'.repeat(player.lives)}</span>
      <span class="score">⭐ ${player.score}</span>
      ${!player.alive ? '<span style="color: #999">💀</span>' : ''}
    </div>
  `).join('');
}

// Игровой цикл
function startGameLoop() {
  // Отправка движения с фиксированной скоростью (10 раз в секунду)
  if (state.moveInterval) {
    clearInterval(state.moveInterval);
  }
  
  state.moveInterval = setInterval(() => {
    if (!state.gameStarted) return;
    
    let dx = 0, dy = 0;
    if (state.keys['KeyW'] || state.keys['ArrowUp']) dy = -1;
    if (state.keys['KeyS'] || state.keys['ArrowDown']) dy = 1;
    if (state.keys['KeyA'] || state.keys['ArrowLeft']) dx = -1;
    if (state.keys['KeyD'] || state.keys['ArrowRight']) dx = 1;
    
    // Нормализация диагонального движения
    if (dx !== 0 && dy !== 0) {
      dx *= 0.707;
      dy *= 0.707;
    }
    
    if (dx !== 0 || dy !== 0) {
      state.ws.send(JSON.stringify({
        type: 'move',
        dx: dx,
        dy: dy
      }));
    }
  }, 100); // 10 раз в секунду
  
  function gameLoop() {
    if (!state.gameStarted) return;
    
    // Отправка позиции курсора
    state.ws.send(JSON.stringify({
      type: 'cursor',
      x: state.mouse.x,
      y: state.mouse.y
    }));
    
    // Отрисовка
    render();
    
    requestAnimationFrame(gameLoop);
  }
  
  gameLoop();
}

// Отрисовка игры
function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  // Фон
  ctx.fillStyle = '#34495e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  // Сетка
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  for (let x = 0; x < canvas.width; x += 50) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y < canvas.height; y += 50) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
  
  // Препятствия
  ctx.fillStyle = '#7f8c8d';
  ctx.strokeStyle = '#95a5a6';
  ctx.lineWidth = 2;
  for (const obs of state.obstacles) {
    ctx.fillRect(obs.x, obs.y, obs.width, obs.height);
    ctx.strokeRect(obs.x, obs.y, obs.width, obs.height);
  }
  
  // Игроки
  for (let i = 0; i < state.players.length; i++) {
    const player = state.players[i];
    const color = state.colors[i % state.colors.length];
    
    if (!player.alive) continue;
    
    // Тень
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(player.x + 3, player.y + 3, 15, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    
    // Тело
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(player.x, player.y, 15, 0, Math.PI * 2);
    ctx.fill();
    
    // Обводка
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 2;
    ctx.stroke();
    
    // Корона для предыдущего победителя
    if (player.isPreviousWinner) {
      ctx.font = '20px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('👑', player.x, player.y - 20);
    }
    
    // Имя
    ctx.fillStyle = 'white';
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(player.name, player.x, player.y - 25);
    
    // Жизни
    ctx.font = '10px Arial';
    ctx.fillText('❤️'.repeat(player.lives), player.x, player.y + 28);
  }
  
  // Пули
  ctx.fillStyle = '#f39c12';
  ctx.strokeStyle = '#e67e22';
  ctx.lineWidth = 2;
  for (const bullet of state.bullets) {
    ctx.beginPath();
    ctx.arc(bullet.x, bullet.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  
  // Линия прицеливания для локального игрока
  const localPlayer = state.players.find(p => p.id === state.playerId);
  if (localPlayer && localPlayer.alive) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(localPlayer.x, localPlayer.y);
    ctx.lineTo(state.mouse.x, state.mouse.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// Обработка ввода
document.addEventListener('keydown', (e) => {
  // Игнорируем F11, F5, и другие системные клавиши
  if (e.key === 'F11' || e.key === 'F5' || e.key === 'F12') {
    return;
  }
  
  // Только если игра запущена
  if (state.gameStarted) {
    state.keys[e.code] = true;
    e.preventDefault();
  }
});

document.addEventListener('keyup', (e) => {
  if (e.key === 'F11' || e.key === 'F5' || e.key === 'F12') {
    return;
  }
  
  state.keys[e.code] = false;
});

// Фокус на поле ввода имени при загрузке
window.addEventListener('load', () => {
  playerNameInput.focus();
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  // Преобразование координат мыши к игровым координатам
  state.mouse.x = (e.clientX - rect.left) / state.scale;
  state.mouse.y = (e.clientY - rect.top) / state.scale;
});

canvas.addEventListener('mousedown', (e) => {
  if (state.gameStarted) {
    state.ws.send(JSON.stringify({
      type: 'fire',
      targetX: state.mouse.x,
      targetY: state.mouse.y
    }));
  }
});

// Кнопки
joinBtn.addEventListener('click', connect);

playerNameInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') connect();
});

startVoteBtn.addEventListener('click', () => {
  state.ws.send(JSON.stringify({ type: 'voteStart' }));
  startVoteBtn.disabled = true;
  voteStatus.textContent = 'Ваш голос учтён!';
});

newGameBtn.addEventListener('click', () => {
  state.ws.send(JSON.stringify({ type: 'voteNewGame' }));
  newGameBtn.disabled = true;
  newGameVoteStatus.textContent = 'Ваш голос учтён!';
});

// Предотвращение контекстного меню на canvas
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
