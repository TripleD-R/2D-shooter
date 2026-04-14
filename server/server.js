const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const cors = require('cors');

const app = express();
const server = http.createServer(app);

// Настройка CORS для Render
app.use(cors({
  origin: ['https://twod-shooter-oq51.onrender.com', 'http://localhost:3000'],
  methods: ['GET', 'POST'],
  credentials: true
}));

// Настройка WebSocket сервера
const wss = new WebSocket.Server({
  server,
  perMessageDeflate: false,
  clientTracking: true
});

// IP-диапазоны Render для доверенных прокси
const RENDER_IP_RANGES = [
  '74.220.51.0/24',
  '74.220.59.0/24'
];

app.use(express.static(path.join(__dirname, '../client')));

// Игровые константы
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const MAX_LIVES = 3;
const MAX_SCORE = 3;
const PLAYER_RADIUS = 15;
const PLAYER_SPEED = 4;
const BULLET_SPEED = 8;
const FIRE_RATE = 300; // мс между выстрелами
const MAP_WIDTH = 1200;
const MAP_HEIGHT = 800;
const OBSTACLE_COUNT = 15;

// Состояние игры
let gameState = {
  players: new Map(),
  bullets: [],
  obstacles: [],
  roundStarted: false,
  roundVotes: new Set(),
  newGameVotes: new Set(),
  previousWinner: null,
  gameLoop: null
};

// Генерация препятствий
function generateObstacles() {
  const obstacles = [];
  for (let i = 0; i < OBSTACLE_COUNT; i++) {
    const width = 40 + Math.random() * 80;
    const height = 40 + Math.random() * 80;
    const x = 100 + Math.random() * (MAP_WIDTH - 200 - width);
    const y = 100 + Math.random() * (MAP_HEIGHT - 200 - height);
    
    // Проверка, чтобы препятствия не пересекались
    let overlaps = false;
    for (const obs of obstacles) {
      if (x < obs.x + obs.width + 20 &&
          x + width + 20 > obs.x &&
          y < obs.y + obs.height + 20 &&
          y + height + 20 > obs.y) {
        overlaps = true;
        break;
      }
    }
    
    if (!overlaps) {
      obstacles.push({ x, y, width, height });
    }
  }
  return obstacles;
}

// Проверка коллизии с препятствиями
function collidesWithObstacle(x, y, radius) {
  for (const obs of gameState.obstacles) {
    const closestX = Math.max(obs.x, Math.min(x, obs.x + obs.width));
    const closestY = Math.max(obs.y, Math.min(y, obs.y + obs.height));
    const distanceX = x - closestX;
    const distanceY = y - closestY;
    const distance = Math.sqrt(distanceX * distanceX + distanceY * distanceY);
    if (distance < radius) {
      return true;
    }
  }
  return false;
}

// Проверка коллизии пули с препятствиями
function bulletCollidesWithObstacle(x, y) {
  for (const obs of gameState.obstacles) {
    if (x >= obs.x && x <= obs.x + obs.width &&
        y >= obs.y && y <= obs.y + obs.height) {
      return true;
    }
  }
  return false;
}

// Позиционирование игроков
function positionPlayers() {
  const players = Array.from(gameState.players.values());
  const positions = [
    { x: 50, y: 50 },
    { x: MAP_WIDTH - 50, y: 50 },
    { x: 50, y: MAP_HEIGHT - 50 },
    { x: MAP_WIDTH - 50, y: MAP_HEIGHT - 50 }
  ];
  
  players.forEach((player, i) => {
    player.x = positions[i].x;
    player.y = positions[i].y;
    player.lives = MAX_LIVES;
    player.alive = true;
    player.lastFire = 0;
  });
}

// Старт раунда
function startRound() {
  gameState.obstacles = generateObstacles();
  positionPlayers();
  gameState.bullets = [];
  gameState.roundStarted = true;
  gameState.roundVotes.clear();
  
  broadcast({
    type: 'roundStart',
    obstacles: gameState.obstacles,
    players: getPlayerStates()
  });
  
  if (!gameState.gameLoop) {
    gameState.gameLoop = setInterval(updateGame, 1000 / 60);
  }
}

// Обновление игрового состояния
function updateGame() {
  if (!gameState.roundStarted) return;
  
  // Обновление пуль
  for (let i = gameState.bullets.length - 1; i >= 0; i--) {
    const bullet = gameState.bullets[i];
    bullet.x += bullet.vx;
    bullet.y += bullet.vy;
    
    // Проверка выхода за границы
    if (bullet.x < 0 || bullet.x > MAP_WIDTH || bullet.y < 0 || bullet.y > MAP_HEIGHT) {
      gameState.bullets.splice(i, 1);
      continue;
    }
    
    // Проверка коллизии с препятствиями
    if (bulletCollidesWithObstacle(bullet.x, bullet.y)) {
      gameState.bullets.splice(i, 1);
      continue;
    }
    
    // Проверка попадания в игроков
    let hit = false;
    for (const player of gameState.players.values()) {
      if (player.id === bullet.ownerId || !player.alive) continue;
      
      const dx = bullet.x - player.x;
      const dy = bullet.y - player.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < PLAYER_RADIUS) {
        player.lives--;
        if (player.lives <= 0) {
          player.alive = false;
        }
        
        broadcast({
          type: 'playerHit',
          playerId: player.id,
          lives: player.lives,
          alive: player.alive
        });
        
        gameState.bullets.splice(i, 1);
        hit = true;
        break;
      }
    }
  }
  
  // Проверка окончания раунда
  const alivePlayers = Array.from(gameState.players.values()).filter(p => p.alive);
  
  if (alivePlayers.length <= 1) {
    if (alivePlayers.length === 1) {
      const winner = alivePlayers[0];
      winner.score++;
      
      gameState.previousWinner = winner.id;
      
      broadcast({
        type: 'roundEnd',
        winnerId: winner.id,
        winnerName: winner.name,
        score: winner.score,
        players: getPlayerStates()
      });
      
      // Проверка победы в игре
      if (winner.score >= MAX_SCORE) {
        endGame(winner);
        return;
      }
    }
    
    gameState.roundStarted = false;
    clearInterval(gameState.gameLoop);
    gameState.gameLoop = null;
    
    // Авто-голосование за новый раунд
    setTimeout(() => {
      gameState.roundVotes.clear();
      broadcast({
        type: 'roundVoteRequest',
        players: getPlayerStates()
      });
    }, 2000);
  }
  
  // Отправка обновлений
  broadcast({
    type: 'gameUpdate',
    bullets: gameState.bullets,
    players: getPlayerStates()
  });
}

// Конец игры
function endGame(winner) {
  broadcast({
    type: 'gameEnd',
    winnerId: winner.id,
    winnerName: winner.name,
    players: getPlayerStates()
  });
  
  gameState.roundStarted = false;
  clearInterval(gameState.gameLoop);
  gameState.gameLoop = null;
}

// Получение состояния игроков
function getPlayerStates() {
  const players = [];
  for (const player of gameState.players.values()) {
    players.push({
      id: player.id,
      name: player.name,
      x: player.x,
      y: player.y,
      lives: player.lives,
      score: player.score,
      alive: player.alive,
      isPreviousWinner: player.id === gameState.previousWinner
    });
  }
  return players;
}

// Рассылка всем клиентам
function broadcast(message) {
  const data = JSON.stringify(message);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

// Обработка подключения
wss.on('connection', (ws) => {
  console.log('Новый игрок подключился');
  
  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      switch (data.type) {
        case 'join': {
          if (gameState.players.size >= MAX_PLAYERS) {
            ws.send(JSON.stringify({ type: 'lobbyFull' }));
            return;
          }
          
          const player = {
            id: uuidv4(),
            name: data.name || `Игрок ${gameState.players.size + 1}`,
            x: 0,
            y: 0,
            lives: MAX_LIVES,
            score: 0,
            alive: true,
            ws: ws,
            lastFire: 0
          };
          
          gameState.players.set(player.id, player);
          ws.playerId = player.id;
          
          // Отправка информации о подключении
          ws.send(JSON.stringify({
            type: 'joined',
            playerId: player.id,
            players: getPlayerStates(),
            obstacleCount: gameState.obstacles.length,
            previousWinner: gameState.previousWinner
          }));
          
          // Уведомление остальных
          broadcast({
            type: 'playerJoined',
            players: getPlayerStates()
          });
          
          console.log(`Игрок ${player.name} (${player.id}) присоединился`);
          break;
        }
        
        case 'move': {
          const player = gameState.players.get(ws.playerId);
          if (!player || !player.alive || !gameState.roundStarted) return;
          
          let newX = player.x + data.dx * PLAYER_SPEED;
          let newY = player.y + data.dy * PLAYER_SPEED;
          
          // Ограничение по границам карты
          newX = Math.max(PLAYER_RADIUS, Math.min(MAP_WIDTH - PLAYER_RADIUS, newX));
          newY = Math.max(PLAYER_RADIUS, Math.min(MAP_HEIGHT - PLAYER_RADIUS, newY));
          
          // Проверка коллизии с препятствиями
          if (!collidesWithObstacle(newX, newY, PLAYER_RADIUS)) {
            player.x = newX;
            player.y = newY;
          }
          break;
        }
        
        case 'fire': {
          const player = gameState.players.get(ws.playerId);
          if (!player || !player.alive || !gameState.roundStarted) return;
          
          const now = Date.now();
          if (now - player.lastFire < FIRE_RATE) return;
          
          player.lastFire = now;
          
          const angle = Math.atan2(data.targetY - player.y, data.targetX - player.x);
          const bullet = {
            x: player.x + Math.cos(angle) * (PLAYER_RADIUS + 5),
            y: player.y + Math.sin(angle) * (PLAYER_RADIUS + 5),
            vx: Math.cos(angle) * BULLET_SPEED,
            vy: Math.sin(angle) * BULLET_SPEED,
            ownerId: player.id
          };
          
          gameState.bullets.push(bullet);
          break;
        }
        
        case 'voteStart': {
          const player = gameState.players.get(ws.playerId);
          if (!player) return;
          
          gameState.roundVotes.add(ws.playerId);
          
          // Проверка, все ли проголосовали
          if (gameState.roundVotes.size >= gameState.players.size && gameState.players.size >= MIN_PLAYERS) {
            startRound();
          } else {
            broadcast({
              type: 'voteUpdate',
              votes: gameState.roundVotes.size,
              needed: gameState.players.size
            });
          }
          break;
        }
        
        case 'voteNewGame': {
          const player = gameState.players.get(ws.playerId);
          if (!player) return;
          
          gameState.newGameVotes.add(ws.playerId);
          
          if (gameState.newGameVotes.size >= gameState.players.size) {
            // Сброс очков
            for (const p of gameState.players.values()) {
              p.score = 0;
            }
            gameState.previousWinner = null;
            gameState.newGameVotes.clear();
            
            broadcast({
              type: 'newGameStarted',
              players: getPlayerStates()
            });
          }
          break;
        }
        
        case 'cursor': {
          broadcast({
            type: 'cursorUpdate',
            playerId: ws.playerId,
            x: data.x,
            y: data.y
          });
          break;
        }
      }
    } catch (err) {
      console.error('Ошибка обработки сообщения:', err);
    }
  });
  
  ws.on('close', () => {
    if (ws.playerId) {
      const player = gameState.players.get(ws.playerId);
      if (player) {
        console.log(`Игрок ${player.name} отключился`);
      }
      
      gameState.players.delete(ws.playerId);
      gameState.roundVotes.delete(ws.playerId);
      gameState.newGameVotes.delete(ws.playerId);
      
      broadcast({
        type: 'playerLeft',
        players: getPlayerStates()
      });
      
      // Если игроков меньше минимума, сброс
      if (gameState.players.size < MIN_PLAYERS) {
        gameState.roundStarted = false;
        gameState.roundVotes.clear();
        gameState.newGameVotes.clear();
        if (gameState.gameLoop) {
          clearInterval(gameState.gameLoop);
          gameState.gameLoop = null;
        }
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
  console.log(`Откройте http://localhost:${PORT} в браузере`);
});
