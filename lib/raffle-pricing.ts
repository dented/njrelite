export function ticketPrice(count: number) {
  return Math.floor(count / 3) * 2500 + (count % 3) * 1000;
}

export function validCount(count: number) {
  // Keep the issued ticket list within a single DynamoDB item.
  return Number.isSafeInteger(count) && count > 0 && count <= 10000;
}
