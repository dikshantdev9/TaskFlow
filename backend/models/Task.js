const { createFirestoreModel, makeValidationError } = require('../utils/firestoreModel');

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

const Task = createFirestoreModel({
  collection: 'tasks',
  timestamps: true,
  dateFields: ['startDate', 'dueDate', 'completedAt', 'deletedAt'],
  idFields: ['user', 'category'],
  populateRefs: {
    category: { collection: 'categories' },
  },
  defaults: () => ({
    user: null,
    title: '',
    description: '',
    notes: '',
    category: null,
    tags: [],
    priority: 'medium',
    startDate: null,
    dueDate: null,
    progress: 0,
    subtaskCount: 0,
    completedCount: 0,
    status: 'active',
    completedAt: null,
    pinned: false,
    color: '#0F7A52',
    deleted: false,
    deletedAt: null,
  }),
  validate(doc) {
    if (!doc.user) throw makeValidationError('user', 'User is required');
    if (!doc.title || !String(doc.title).trim()) {
      throw makeValidationError('title', 'Task title is required');
    }
    doc.title = String(doc.title).trim().slice(0, 140);
    doc.description = String(doc.description || '').slice(0, 2000);
    doc.notes = String(doc.notes || '').slice(0, 5000);

    if (!PRIORITIES.includes(doc.priority)) {
      throw makeValidationError('priority', `Invalid priority: ${doc.priority}`);
    }
    if (!['active', 'completed'].includes(doc.status)) {
      throw makeValidationError('status', `Invalid status: ${doc.status}`);
    }
    if (!Array.isArray(doc.tags)) doc.tags = [];
  },
});

module.exports = Task;
module.exports.PRIORITIES = PRIORITIES;
