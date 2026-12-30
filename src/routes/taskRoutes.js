const express = require('express');
const Task = require('../models/Task');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/tasks/users - List users for task assignment
router.get('/users', protect, async (req, res) => {
  try {
    const users = await User.find({}, 'name email role').sort({ name: 1 });
    res.json(users);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// GET /api/tasks/export - Export tasks as CSV
router.get('/export', protect, async (req, res) => {
  try {
    const filter = ['Admin', 'Manager'].includes(req.user.role)
      ? {}
      : { assignedTo: req.user.id };
    const tasks = await Task.find(filter).populate('assignedTo', 'name email').sort({ eventDate: -1 });

    const escapeCsv = (val) => `"${String(val || '').replace(/"/g, '""')}"`;
    const header = ['Title', 'Event/Project', 'Priority', 'Status', 'Assignee', 'Due Date'].join(',');
    const rows = tasks.map((t) =>
      [
        escapeCsv(t.title),
        escapeCsv(t.eventName),
        escapeCsv(t.priority),
        escapeCsv(t.status),
        escapeCsv(t.assignedTo?.name || ''),
        escapeCsv(t.eventDate ? new Date(t.eventDate).toISOString().split('T')[0] : '')
      ].join(',')
    );

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="cmr-tasks.csv"');
    res.send([header, ...rows].join('\n'));
  } catch (error) {
    res.status(500).json({ message: 'Export failed', error: error.message });
  }
});

// GET /api/tasks - Admin/Manager see all tasks; Employee sees only assigned tasks
router.get('/', protect, async (req, res) => {
  try {
    const filter = ['Admin', 'Manager'].includes(req.user.role)
      ? {}
      : { assignedTo: req.user.id };

    const tasks = await Task.find(filter)
      .populate('assignedTo', 'name email role')
      .sort({ eventDate: -1, createdAt: -1 });
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// POST /api/tasks - Create a new task
router.post('/', protect, async (req, res) => {
  try {
    const isPrivileged = ['Admin', 'Manager'].includes(req.user.role);
    const task = await Task.create({
      ...req.body,
      assignedBy: req.user.id,
      assignedTo: isPrivileged ? (req.body.assignedTo || req.user.id) : req.user.id,
      activityLog: [{ action: 'Created task', user: req.user.name }]
    });
    const populated = await task.populate('assignedTo', 'name email role');
    res.status(201).json(populated);
  } catch (error) {
    res.status(400).json({ message: 'Invalid task data', error: error.message });
  }
});

// PATCH /api/tasks/:id/status - Fast status update for drag-and-drop
router.patch('/:id/status', protect, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const isPrivileged = ['Admin', 'Manager'].includes(req.user.role);
    if (!isPrivileged && task.assignedTo.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden: you can only update your own tasks' });
    }

    task.status = req.body.status;
    task.activityLog.push({ action: `Moved status to ${req.body.status}`, user: req.user.name });
    await task.save();
    await task.populate('assignedTo', 'name email role');
    res.json(task);
  } catch (error) {
    res.status(400).json({ message: 'Status update failed', error: error.message });
  }
});

// PATCH /api/tasks/:id - Only Admin/Manager can edit task details
router.patch('/:id', protect, authorize('Admin', 'Manager'), async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    Object.assign(task, req.body);
    task.activityLog.push({ action: 'Updated task details', user: req.user.name });
    await task.save();
    await task.populate('assignedTo', 'name email role');
    res.json(task);
  } catch (error) {
    res.status(400).json({ message: 'Update failed', error: error.message });
  }
});

// POST /api/tasks/:id/proofs - Employee or Admin can attach proof document/link
router.post('/:id/proofs', protect, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    task.proofs.push({
      label: req.body.label || 'Proof Link',
      url: req.body.url,
      uploadedBy: req.user.name
    });
    task.activityLog.push({ action: `Submitted proof: ${req.body.label || req.body.url}`, user: req.user.name });
    await task.save();
    await task.populate('assignedTo', 'name email role');
    res.json(task);
  } catch (error) {
    res.status(400).json({ message: 'Failed to submit proof', error: error.message });
  }
});

// DELETE /api/tasks/:id - Delete a task
router.delete('/:id', protect, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const isPrivileged = ['Admin', 'Manager'].includes(req.user.role);
    if (!isPrivileged && task.assignedTo.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Forbidden' });
    }

    await task.deleteOne();
    res.json({ message: 'Task deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Delete failed', error: error.message });
  }
});

// POST /api/tasks/:id/subtasks - Add subtask
router.post('/:id/subtasks', protect, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    task.subtasks.push({ text: req.body.text, completed: false });
    task.activityLog.push({ action: `Added subtask "${req.body.text}"`, user: req.user.name });
    await task.save();
    await task.populate('assignedTo', 'name email role');
    res.json(task);
  } catch (error) {
    res.status(400).json({ message: 'Failed to add subtask', error: error.message });
  }
});

// PATCH /api/tasks/:id/subtasks/:subId - Toggle subtask
router.patch('/:id/subtasks/:subId', protect, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const sub = task.subtasks.id(req.params.subId);
    if (!sub) return res.status(404).json({ message: 'Subtask not found' });

    sub.completed = req.body.completed !== undefined ? req.body.completed : !sub.completed;
    await task.save();
    await task.populate('assignedTo', 'name email role');
    res.json(task);
  } catch (error) {
    res.status(400).json({ message: 'Failed to update subtask', error: error.message });
  }
});

// POST /api/tasks/:id/comments - Add comment
router.post('/:id/comments', protect, async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });

    task.comments.push({ author: req.user.name, text: req.body.text });
    task.activityLog.push({ action: 'Added a comment', user: req.user.name });
    await task.save();
    await task.populate('assignedTo', 'name email role');
    res.json(task);
  } catch (error) {
    res.status(400).json({ message: 'Failed to add comment', error: error.message });
  }
});

module.exports = router;
