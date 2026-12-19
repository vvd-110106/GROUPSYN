const clock = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh',
});

export function itineraryClock(timestamp: string) {
  return clock.format(new Date(timestamp));
}

export function itineraryInstant(date: string, time: string) {
  return new Date(`${date}T${time}:00+07:00`).toISOString();
}
