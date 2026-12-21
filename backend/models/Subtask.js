const { createFirestoreModel, makeValidationError } = require('../utils/firestoreModel');

const Subtask = createFirestoreModel({
  collection: 'subtasks',
  timestamps: true,
  dateFields: ['date', 'completedAt'],
  idFields: ['task', 'user'],
  populateRefs: {
    task: { collection: 'tasks' },
  },
  defaults: () => ({
    task: null,
    user: null,
    title: '',
    notes: '',
    date: null,
    completed: false,
    completedAt: null,
    order: 0,
    estimateMinutes: null,
  }),
  validate(doc) {
    if (!doc.task) throw makeValidationError('task', 'Task is required');
    if (!doc.user) throw makeValidationError('user', 'User is required');
    if (!doc.title || !String(doc.title).trim()) {
      throw makeValidationError('title', 'Subtask title is required');
    }
    if (!doc.date) throw makeValidationError('date', 'Subtask date is required');
    doc.title = String(doc.title).trim().slice(0, 160);
    doc.notes = String(doc.notes || '').slice(0, 1000);
    doc.completed = Boolean(doc.completed);
    doc.order = Number(doc.order) || 0;
  },
});

module.exports = Subtask;
