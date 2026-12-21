const bcrypt = require('bcryptjs');
const { createFirestoreModel, makeValidationError } = require('../utils/firestoreModel');

const User = createFirestoreModel({
  collection: 'users',
  timestamps: true,
  hiddenFields: ['password'],
  dateFields: [
    'lastLogin',
    'subscription.requestedAt',
    'subscription.approvedAt',
    'subscription.expiresAt',
  ],
  uniqueFields: ['email'],
  defaults: () => ({
    name: '',
    email: '',
    phone: '',
    avatarColor: '#0F7A52',
    bio: '',
    timezone: 'Asia/Kolkata',
    role: 'user',
    loginCount: 0,
    lastLogin: null,
    plan: 'free',
    isPro: false,
    subscription: {
      status: 'inactive',
      plan: 'free',
      billingCycle: 'monthly',
      transactionId: null,
      amount: 0,
      requestedAt: null,
      approvedAt: null,
      expiresAt: null,
    },
    streak: {
      current: 0,
      longest: 0,
      lastActiveDate: null,
    },
    settings: {
      theme: 'system',
      accent: 'emerald',
      weekStart: 'mon',
      notifications: {
        dueSoon: true,
        dailyDigest: true,
        streakReminder: true,
        phoneAlerts: true,
        pendingTaskSms: true,
      },
      compactMode: false,
    },
  }),
  validate(doc, { isNew }) {
    if (!doc.name || !String(doc.name).trim()) {
      throw makeValidationError('name', 'Name is required');
    }
    doc.name = String(doc.name).trim().slice(0, 60);

    if (!doc.email || !/^\S+@\S+\.\S+$/.test(String(doc.email))) {
      throw makeValidationError('email', 'Please provide a valid email');
    }

    if (isNew && (!doc.password || String(doc.password).length < 6)) {
      throw makeValidationError('password', 'Password is required (min 6 characters)');
    }
  },
  async beforeSave(doc, { isNew, original }) {
    if (doc.email) doc.email = String(doc.email).trim().toLowerCase();
    if (doc.phone !== undefined) doc.phone = String(doc.phone).trim();
    if (doc.bio !== undefined) doc.bio = String(doc.bio).slice(0, 240);

    if (doc.password !== undefined) {
      const changed = isNew || !original || doc.password !== original.password;
      if (changed) {
        if (String(doc.password).length < 6) {
          throw makeValidationError('password', 'Password must be at least 6 characters');
        }
        doc.password = await bcrypt.hash(String(doc.password), 10);
      }
    }
  },
  methods: {
    matchPassword(entered) {
      return bcrypt.compare(String(entered), String(this.password || ''));
    },
    toPublic() {
      const o = this.toObject();
      delete o.password;
      return o;
    },
  },
});

module.exports = User;
