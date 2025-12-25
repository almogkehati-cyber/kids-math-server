import express from 'express'
import { createServer } from 'http'
import { Server } from 'socket.io'
import cors from 'cors'

const app = express()

// Allow CORS from any origin in production
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'https://glistening-buttercream-c909a9.netlify.app'
]

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true)
    if (allowedOrigins.indexOf(origin) !== -1 || origin.includes('netlify.app')) {
      callback(null, true)
    } else {
      callback(new Error('Not allowed by CORS'))
    }
  },
  credentials: true
}))

const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: {
    origin: function (origin, callback) {
      if (!origin) return callback(null, true)
      if (allowedOrigins.indexOf(origin) !== -1 || origin.includes('netlify.app')) {
        callback(null, true)
      } else {
        callback(new Error('Not allowed by CORS'))
      }
    },
    methods: ["GET", "POST"],
    credentials: true
  }
})

// Health check endpoint
app.get('/', (req, res) => {
  res.json({ 
    status: 'Server is running!',
    message: 'Kids Math Game Server',
    timestamp: new Date().toISOString()
  })
})

const rooms = new Map()
const waitingPlayers = {
  cooperative: [],
  competitive: [],
  normal: []
}

function generateRoomCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let code = ''
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return code
}

io.on('connection', (socket) => {
  console.log('שחקן התחבר:', socket.id)

  socket.on('createRoom', ({ playerName, mode }) => {
    const roomCode = generateRoomCode()
    rooms.set(roomCode, {
      players: [{ id: socket.id, name: playerName }],
      full: false,
      mode: mode || 'normal'
    })
    socket.join(roomCode)
    socket.emit('roomCreated', roomCode)
    console.log(`חדר נוצר: ${roomCode} על ידי ${playerName} (מצב: ${mode})`)
  })

  socket.on('joinRoom', ({ roomCode, playerName, mode }) => {
    const room = rooms.get(roomCode)
    
    if (!room) {
      const newRoomCode = generateRoomCode()
      rooms.set(newRoomCode, {
        players: [{ id: socket.id, name: playerName }],
        full: false,
        mode: mode || 'normal'
      })
      socket.join(newRoomCode)
      socket.emit('roomCreated', newRoomCode)
      console.log(`חדר נוצר: ${newRoomCode} על ידי ${playerName} (מצב: ${mode})`)
      return
    }
    
    if (room.full) {
      socket.emit('error', 'החדר מלא')
      return
    }
    
    room.players.push({ id: socket.id, name: playerName })
    room.full = true
    socket.join(roomCode)
    
    const opponent = room.players[0]
    socket.emit('roomJoined', { roomCode, opponent: opponent.name })
    
    io.to(opponent.id).emit('opponentJoined', playerName)
    
    console.log(`${playerName} הצטרף לחדר ${roomCode}`)
  })

  socket.on('joinRandom', ({ playerName, mode }) => {
    const gameMode = mode || 'normal'
    const modeQueue = waitingPlayers[gameMode]
    
    if (modeQueue.length > 0) {
      const opponent = modeQueue.shift()
      const roomCode = generateRoomCode()
      
      rooms.set(roomCode, {
        players: [
          { id: opponent.id, name: opponent.name },
          { id: socket.id, name: playerName }
        ],
        full: true,
        mode: gameMode
      })
      
      socket.join(roomCode)
      opponent.socket.join(roomCode)
      
      socket.emit('roomJoined', { roomCode, opponent: opponent.name })
      opponent.socket.emit('opponentJoined', playerName)
      
      console.log(`התאמה אוטומטית (מצב ${gameMode}): ${opponent.name} ו-${playerName} בחדר ${roomCode}`)
    } else {
      modeQueue.push({ id: socket.id, name: playerName, socket })
      const roomCode = generateRoomCode()
      rooms.set(roomCode, {
        players: [{ id: socket.id, name: playerName }],
        full: false,
        mode: gameMode
      })
      socket.join(roomCode)
      socket.emit('roomCreated', roomCode)
      console.log(`${playerName} ממתין להתאמה אוטומטית (מצב ${gameMode})`)
    }
  })

  socket.on('answer', (data) => {
    const roomCode = Array.from(socket.rooms).find(room => room !== socket.id)
    if (roomCode) {
      socket.to(roomCode).emit('opponentAnswer', data)
    }
  })
  
  socket.on('cooperativeAnswer', (data) => {
    const roomCode = Array.from(socket.rooms).find(room => room !== socket.id)
    if (roomCode) {
      socket.to(roomCode).emit('cooperativeAnswer', data)
    }
  })

  socket.on('disconnect', () => {
    console.log('שחקן התנתק:', socket.id)
    
    for (const mode in waitingPlayers) {
      const waitingIndex = waitingPlayers[mode].findIndex(p => p.id === socket.id)
      if (waitingIndex !== -1) {
        waitingPlayers[mode].splice(waitingIndex, 1)
      }
    }
    
    for (const [roomCode, room] of rooms.entries()) {
      const playerIndex = room.players.findIndex(p => p.id === socket.id)
      if (playerIndex !== -1) {
        const opponent = room.players.find(p => p.id !== socket.id)
        if (opponent) {
          io.to(opponent.id).emit('opponentDisconnected')
        }
        rooms.delete(roomCode)
        console.log(`חדר ${roomCode} נסגר`)
        break
      }
    }
  })
})

const PORT = process.env.PORT || 3001
httpServer.listen(PORT, () => {
  console.log(`🚀 שרת רץ על פורט ${PORT}`)
})
