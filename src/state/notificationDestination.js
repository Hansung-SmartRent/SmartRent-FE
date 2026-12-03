const student = {
  INQUIRY: () => ({ screen: 'Inquiry' }),
  PURCHASE_REQUEST: () => ({ screen: 'Purchase' }),
  WARNING: () => ({ screen: 'Warnings' }),
  USER: () => ({ screen: 'Main', params: { screen: 'My' } }),
  MODEL: modelId => ({ screen: 'Detail', params: { modelId } }),
};
const admin = {
  INQUIRY: () => ({ screen: 'AdminRequests', params: { type: 'inquiries' } }),
  PURCHASE_REQUEST: () => ({ screen: 'AdminRequests', params: { type: 'purchases' } }),
  USER: userId => ({ screen: 'AdminStudentDetail', params: { userId } }),
  MODEL: modelId => ({ screen: 'AdminModelEdit', params: { modelId } }),
};

export function notificationDestination(role, { relatedType, relatedId }) {
  if (role !== 'student' && role !== 'admin') return null;
  if (!Number.isSafeInteger(relatedId) || relatedId <= 0) return null;
  if (relatedType === 'RENTAL') return { screen: 'RentalDetail', params: { bookingId: relatedId } };
  const routes = role === 'admin' ? admin : student;
  return Object.hasOwn(routes, relatedType) ? routes[relatedType](relatedId) : null;
}
