
const dns = require('dns');

// Use public DNS servers for MongoDB SRV lookup
dns.setServers(['8.8.8.8', '1.1.1.1']);

const mongoose = require('mongoose');

// Connect to MongoDB Atlas
const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('MongoDB Atlas connected');
  } catch (err) {
    console.error('MongoDB connection failed:', err);
    process.exit(1);
  }
};

module.exports = connectDB;
