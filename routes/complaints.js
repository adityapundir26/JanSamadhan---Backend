const express = require('express');
const Complaint = require('../models/Complaint');
const User = require('../models/User');
const { protect, allow } = require('../middleware/auth');
const upload = require('../middleware/upload');

const router = express.Router();
router.use(protect);

const populate = (q) =>
  q
    .populate('citizen', 'name email')
    .populate('department', 'name')
    .populate('assignedTo', 'name email');

// GET /api/complaints  -> role based list with optional filters
router.get('/', async (req, res) => {
  try {
    const { status, category, search } = req.query;
    const filter = {};
    if (req.user.role === 'citizen') filter.citizen = req.user._id;
    if (req.user.role === 'officer') filter.assignedTo = req.user._id;
    if (status) filter.status = status;
    if (category) filter.category = category;
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ title: rx }, { location: rx }];
    }
    const complaints = await populate(Complaint.find(filter).sort({ createdAt: -1 }));
    res.json(complaints);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/complaints  (citizen) with optional photograph
router.post('/', allow('citizen'), upload.single('image'), async (req, res) => {
  try {
    const { title, description, category, location } = req.body;
    if (!title || !description || !category || !location) {
      return res.status(400).json({ message: 'Title, description, category and location are required' });
    }
    const complaint = await Complaint.create({
      title,
      description,
      category,
      location,
      image: req.file ? `/uploads/${req.file.filename}` : '',
      citizen: req.user._id,
    });
    res.status(201).json(complaint);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// GET /api/complaints/:id
router.get('/:id', async (req, res) => {
  try {
    const c = await populate(Complaint.findById(req.params.id));
    if (!c) return res.status(404).json({ message: 'Complaint not found' });
    const isOwner = String(c.citizen._id) === String(req.user._id);
    const isOfficer = c.assignedTo && String(c.assignedTo._id) === String(req.user._id);
    if (req.user.role !== 'admin' && !isOwner && !isOfficer) {
      return res.status(403).json({ message: 'You cannot view this complaint' });
    }
    res.json(c);
  } catch (err) {
    res.status(400).json({ message: 'Invalid complaint id' });
  }
});

// PUT /api/complaints/:id/assign  (admin) -> sets department/officer, status Assigned
router.put('/:id/assign', allow('admin'), async (req, res) => {
  try {
    const { department, officer } = req.body;
    if (!department) return res.status(400).json({ message: 'Department is required' });
    if (officer) {
      const o = await User.findOne({ _id: officer, role: 'officer', department });
      if (!o) return res.status(400).json({ message: 'Selected officer does not belong to this department' });
    }
    const c = await Complaint.findById(req.params.id);
    if (!c) return res.status(404).json({ message: 'Complaint not found' });
    c.department = department;
    c.assignedTo = officer || undefined;
    c.status = 'Assigned';
    await c.save();
    res.json(await populate(Complaint.findById(c._id)));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/complaints/:id/status  (officer assigned to it, or admin)
router.put('/:id/status', allow('officer', 'admin'), upload.single('image'), async (req, res) => {
  try {
    const { status, resolutionNote } = req.body;
    if (!['In Progress', 'Resolved'].includes(status)) {
      return res.status(400).json({ message: 'Status must be In Progress or Resolved' });
    }
    const c = await Complaint.findById(req.params.id);
    if (!c) return res.status(404).json({ message: 'Complaint not found' });
    if (req.user.role === 'officer' && String(c.assignedTo) !== String(req.user._id)) {
      return res.status(403).json({ message: 'This complaint is not assigned to you' });
    }
    if (c.status === 'Pending') {
      return res.status(400).json({ message: 'Assign the complaint to a department first' });
    }
    c.status = status;
    if (resolutionNote) c.resolutionNote = resolutionNote;
    if (req.file) c.resolutionImage = `/uploads/${req.file.filename}`;
    await c.save();
    res.json(await populate(Complaint.findById(c._id)));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/complaints/:id/feedback  (citizen who owns it, only when resolved)
router.put('/:id/feedback', allow('citizen'), async (req, res) => {
  try {
    const { rating, feedback } = req.body;
    const c = await Complaint.findOne({ _id: req.params.id, citizen: req.user._id });
    if (!c) return res.status(404).json({ message: 'Complaint not found' });
    if (c.status !== 'Resolved') {
      return res.status(400).json({ message: 'You can rate only resolved complaints' });
    }
    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ message: 'Rating must be between 1 and 5' });
    }
    c.rating = rating;
    c.feedback = feedback || '';
    await c.save();
    res.json(await populate(Complaint.findById(c._id)));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
