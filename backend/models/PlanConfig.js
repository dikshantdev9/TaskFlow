const { createFirestoreModel, makeValidationError } = require('../utils/firestoreModel');

const DEFAULT_PLANS = [
  {
    key: 'monthly',
    name: 'Monthly Pro',
    price: 299,
    days: 30,
    badge: 'Flexible',
    description: 'Month-to-month full power access.',
    equivalentText: '₹299 / month',
    active: true,
  },
  {
    key: 'quarterly',
    name: 'Quarterly Pro',
    price: 699,
    days: 90,
    badge: 'Popular • Save 22%',
    description: '3 Months sprint for focused achievers.',
    equivalentText: '₹233 / month equivalent',
    active: true,
  },
  {
    key: 'yearly',
    name: 'Yearly Pro',
    price: 1999,
    days: 365,
    badge: 'Best Value • Save 45%',
    description: '12 full months of uninterrupted growth.',
    equivalentText: 'Just ₹166 / month',
    active: true,
  },
];

const PlanConfig = createFirestoreModel({
  collection: 'planConfigs',
  timestamps: true,
  uniqueFields: ['key'],
  defaults: () => ({
    key: 'monthly',
    name: '',
    price: 0,
    days: 30,
    badge: '',
    description: '',
    equivalentText: '',
    active: true,
  }),
  validate(doc) {
    if (!['monthly', 'quarterly', 'yearly'].includes(doc.key)) {
      throw makeValidationError('key', `Invalid plan key: ${doc.key}`);
    }
    if (!doc.name || !String(doc.name).trim()) {
      throw makeValidationError('name', 'Plan name is required');
    }
    doc.price = Number(doc.price);
    doc.days = Number(doc.days);
    doc.active = Boolean(doc.active);
  },
});

PlanConfig.getOrSeedPlans = async function getOrSeedPlans() {
  const count = await PlanConfig.countDocuments();
  if (count === 0) {
    await PlanConfig.insertMany(DEFAULT_PLANS);
  }
  return PlanConfig.find().sort({ days: 1 });
};

module.exports = PlanConfig;
