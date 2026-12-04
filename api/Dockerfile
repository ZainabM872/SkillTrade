FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY ratings ./ratings
COPY auth ./auth
COPY community ./community
COPY points ./points
COPY bookings ./bookings
COPY attendance ./attendance
COPY exchanges ./exchanges
COPY goals ./goals
EXPOSE 3001
CMD ["npm", "start"]
