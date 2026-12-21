const { createFirestoreModel, makeValidationError } = require('../utils/firestoreModel');

const Category = createFirestoreModel({
  collection: 'categories',
  timestamps: true,
  idFields: ['user'],
  uniqueCompound: ['user', 'name'],
  defaults: () => ({
    user: null,
    name: '',
    color: '#0F7A52',
    icon: 'folder',
  }),
  validate(doc) {
    if (!doc.user) throw makeValidationError('user', 'User is required');
    if (!doc.name || !String(doc.name).trim()) {
      throw makeValidationError('name', 'Category name is required');
    }
    doc.name = String(doc.name).trim().slice(0, 40);
  },
});

module.exports = Category;
