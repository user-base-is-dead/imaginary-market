import { and, desc, eq, ne } from 'drizzle-orm'
import { db, schema } from '../db/client.js'

/* Names support can use in a chat. Each new chat gets one that customer hasn't met yet. */
const NAMES = [
  'Aarav', 'Aditi', 'Amit', 'Ananya', 'Arjun', 'Diya', 'Farhan', 'Gauri', 'Harsh', 'Ira', 'Ishaan', 'Kavya', 'Kiran', 'Leela', 'Manav', 'Meera',
  'Naina', 'Neel', 'Nisha', 'Omkar', 'Pooja', 'Pranav', 'Rahul', 'Rhea', 'Riya', 'Rohan', 'Sameer', 'Sana', 'Sara', 'Shreya', 'Tara', 'Varun',
  'Alex', 'Anna', 'Chris', 'Daniel', 'Emma', 'Ethan', 'Grace', 'Leo', 'Liam', 'Maya', 'Nora', 'Oliver', 'Ryan', 'Sofia', 'Theo', 'Zoe',
]
const T = schema.supportThreads

/** Picks a name not used in this customer's other chats, and preferably not in anyone's recent ones. */
export async function pickAgentName(who: { userId: string | null; guestKey: string | null }, except?: string) {
  const mine = await db
    .select({ name: T.agentName })
    .from(T)
    .where(and(who.userId ? eq(T.userId, who.userId) : eq(T.guestKey, who.guestKey ?? ''), ne(T.agentName, '')))
  const recent = await db.select({ name: T.agentName }).from(T).where(ne(T.agentName, '')).orderBy(desc(T.lastAt)).limit(24)
  const used = new Set([...mine.map((r) => r.name), except])
  const busy = new Set(recent.map((r) => r.name))
  const free = NAMES.filter((n) => !used.has(n))
  const best = free.filter((n) => !busy.has(n))
  const from = best.length ? best : free.length ? free : NAMES
  return from[Math.floor(Math.random() * from.length)]
}
