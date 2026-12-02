const express = require('express');
const Department = require('../models/Department');
const User = require('../models/User');
const { protect, allow } = require('../middleware/auth');

const router = express.Router();
router.use(protect);

// GET /api/admin/departments  (any logged in user)
router.get('/departments', async (req, res) => {
  res.json(await Department.find().sort('name'));
});

// POST /api/admin/departments  (admin)
router.post('/departments', allow('admin'), async (req, res) => {
  try {
    if (!req.body.name || !req.body.name.trim()) {
      return res.status(400).json({ message: 'Department name is required' });
    }
    res.status(201).json(await Department.create({ name: req.body.name }));
  } catch (err) {
    res.status(400).json({ message: err.code === 11000 ? 'Department already exists' : err.message });
  }
});

// GET /api/admin/officers  (admin)
router.get('/officers', allow('admin'), async (req, res) => {
  res.json(await User.find({ role: 'officer' }).populate('department', 'name').sort('name'));
});

// POST /api/admin/officers  (admin)
router.post('/officers', allow('admin'), async (req, res) => {
  try {
    const { name, email, password, department } = req.body;
    if (!name || !email || !password || !department) {
      return res.status(400).json({ message: 'Name, email, password and department are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    if (await User.findOne({ email: email.toLowerCase() })) {
      return res.status(400).json({ message: 'Email is already registered' });
    }
    const o = await User.create({ name, email, password, department, role: 'officer' });
    res.status(201).json({ _id: o._id, name: o.name, email: o.email });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
