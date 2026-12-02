// Run once:  npm run seed   -> creates departments, one admin and sample officers
const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
require('dotenv').config();
const mongoose = require('mongoose');
const Department = require('./models/Department');
const User = require('./models/User');

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const names = ['Road Maintenance', 'Sanitation', 'Electricity', 'Water Supply', 'Drainage'];
  const depts = {};
  for (const n of names) {
    depts[n] = (await Department.findOne({ name: n })) || (await Department.create({ name: n }));
  }
  const users = [
    { name: 'Admin', email: 'admin@jansamadhan.com', password: 'Admin@123', role: 'admin' },
    { name: 'Road Officer', email: 'road@jansamadhan.com', password: 'Officer@123', role: 'officer', department: depts['Road Maintenance']._id },
    { name: 'Sanitation Officer', email: 'sanitation@jansamadhan.com', password: 'Officer@123', role: 'officer', department: depts['Sanitation']._id },
  ];
  for (const u of users) {
    if (!(await User.findOne({ email: u.email }))) await User.create(u);
  }
  console.log('Seed complete. Admin: admin@jansamadhan.com / Admin@123');
  process.exit(0);
})();
