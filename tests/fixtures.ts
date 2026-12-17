/** A complete, fictional field visit. */
export const demoVisit = () => ({
  info: { visit_at: '2026-01-15T11:30', visit_type: 'first', purpose: 'Demo discovery visit', result: 'requirements', notes: 'Fictional notes for demonstration.', concerns: 'Staff training time' },
  profile: { category: 'Family restaurant', outlets: 1, tables: 12, daily_orders: 80, peak_hours: '1pm-3pm, 8pm-10pm', dine_in: 'yes', takeaway: 'yes', online_orders: 'no', home_delivery: 'not_sure', order_method: 'Paper slips', billing_method: 'Manual bill book', difficulties: 'Orders get lost between waiter and kitchen' },
  tech: { has_desktop: 'no', has_laptop: 'no', has_android: 'yes', device_count: 3, internet_stable: 'yes', wifi: 'yes' },
  printing: { printer_count: 1, auto_kot: 'yes', bill_print: 'yes', print_fallback: 'Write on paper' },
  printers: [{ purpose: 'kitchen', brand: 'Demo', model: 'unknown', connection: 'lan', paper: '80', location: 'Kitchen' }],
  android: { wants_android_print: 'yes', admin_device: 'Counter phone', android_model: 'Demo phone', android_version: '13', kot_printer: 'Kitchen printer', bill_printer: 'Kitchen printer', admin_stays: 'yes' },
  modules: {
    pos: { need: 'required', priority: 'high', explanation: 'Wants quick billing', behavior: 'Make a bill from a table order', acceptance: 'A bill for a table can be made and printed or shown' },
    kds: { need: 'required', priority: 'critical', behavior: 'Kitchen sees new orders', acceptance: 'A new order appears on the kitchen screen' },
    loyalty: { need: 'future', priority: 'low' },
    rider: { need: 'not_required' },
  },
  custom: [{ title: 'Daily summary by waiter', description: 'Owner wants a daily total per waiter', priority: 'medium', feature_type: 'custom', acceptance: 'The report lists each waiter with that day’s total' }],
});

/** The same fictional visit, as the Salesman Portal stores it (with its own checklist answers). */
export const portalCustomer = { restaurant_name: 'Test Kitchen Portal', phone: '9000022222', city: 'Testpur' };
export const portalVisit = () => {
  const v: any = demoVisit();
  return {
    ...v,
    info: { ...v.info, result: 'followup', next_followup: '2099-01-15' },
    portal: {
      intro: { introduced: 'yes', services: 'yes', decision_maker: 'yes', contacts: 'yes' },
      problems: { orders: 'yes', kitchen: 'yes', notes: 'Orders get lost on busy evenings' },
      custom_extra: {},
      confirm: { reviewed: 'yes', next_action: 'Send module list and call back', feedback: 'Happy with the summary' },
    },
  };
};
