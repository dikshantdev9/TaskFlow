const { createFirestoreModel, makeValidationError } = require('../utils/firestoreModel');

const Reminder = createFirestoreModel({
  collection: 'reminders',
  timestamps: true,
  dateFields: ['remindAt'],
  idFields: ['user', 'task', 'subtask'],
  defaults: () => ({
    user: null,
    task: null,
    subtask: null,
    message: '',
    remindAt: null,
    sent: false,
    read: false,
    kind: 'reminder',
  }),
  validate(doc) {
    if (!doc.user) throw makeValidationError('user', 'User is required');
    if (!doc.message || !String(doc.message).trim()) {
      throw makeValidationError('message', 'Reminder message is required');
    }
    if (!doc.remindAt) throw makeValidationError('remindAt', 'remindAt is required');
    doc.message = String(doc.message).slice(0, 240);
    if (!['reminder', 'due', 'streak', 'system'].includes(doc.kind)) {
      throw makeValidationError('kind', `Invalid reminder kind: ${doc.kind}`);
    }
  },
});

module.exports = Reminder;
