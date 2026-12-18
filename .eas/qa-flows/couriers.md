# Courier lane

Coordinate with [customers](customers.md) and [kitchen](kitchen.md) on the same Supper server and run. Wait for the customer lane's placed order ID and the kitchen's ready milestone. Capture the courier identity, order ID and each state change.

1. On Courier, accept the shared order. Before pickup, release it and confirm the first courier no longer has access to the job. Tell the customer and kitchen lanes that reassignment is ready.
2. On Courier 2, accept the same order and confirm pickup. Tell the customer lane when the delivery is in progress.
3. Choose Report a problem, then No building access. Confirm delivery is paused. Wait for Sam's Meet outside reply and verify it is visible before choosing Retry delivery.
4. Mark the order delivered and capture the final status. Do not report or resolve a missing item; the kitchen and customer lanes own the refund milestone.

**Pass:** the first courier loses the released job, Courier 2 completes the route after the host reply, and every capture refers to the same order ID. If reassignment or the reply is missing, stop before delivery and report the last confirmed state.
