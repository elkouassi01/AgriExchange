// Actions admin sur les contacts payés : remboursement (fait à la main en Mobile Money,
// enregistré ici) et réactivation d'un vendeur après paiement de sa pénalité.

const defaultDeps = () => ({
  contactRequestRepo: require('../repositories/mysqlContactRequestRepository'),
  auditLog: require('../repositories/mysqlAuditLogRepository'),
});

const refundContact = async ({ id, admin }, deps = defaultDeps()) => {
  const { contactRequestRepo, auditLog } = deps;
  if (!(await contactRequestRepo.markRefunded(id))) {
    return { status: 409, body: { success: false, message: 'Ce contact n\'est pas à rembourser (déjà remboursé ou non échoué).' } };
  }
  const contact = await contactRequestRepo.findById(id);
  await auditLog.logAction({
    adminId: admin.id, adminNom: admin.nom, action: 'contact.refund', targetType: 'contact_request',
    targetId: id, targetLabel: contact ? contact.product_nom : null, details: { amount: contact ? contact.amount : null },
  });
  return { status: 200, body: { success: true, message: 'Remboursement enregistré' } };
};

const reactivateSeller = async ({ sellerId, admin }, deps = defaultDeps()) => {
  const { contactRequestRepo, auditLog } = deps;
  await contactRequestRepo.reactivateSeller(sellerId);
  await auditLog.logAction({
    adminId: admin.id, adminNom: admin.nom, action: 'user.unsuspend', targetType: 'user',
    targetId: sellerId, details: { reason: 'pénalité de contact réglée' },
  });
  return { status: 200, body: { success: true, message: 'Vendeur réactivé' } };
};

module.exports = { refundContact, reactivateSeller };
