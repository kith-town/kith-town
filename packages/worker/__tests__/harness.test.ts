import { parseJson } from '../src/d1/sql'
import { sitePath } from '../src/http'
import { expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { json } from '../src'
import { d1Sql } from '../src/d1'
import { testDatabase } from '../src/d1/testing'

test('the harness serves Sql and D1 over one database', async () => {
  const db = testDatabase({ sql: ['create table notes (id integer primary key, body text)'] })
  await db.run('insert into notes (body) values (?)', 'one')
  const viaD1 = d1Sql(db)
  expect(await viaD1.first<{ body: string }>('select body from notes')).toEqual({ body: 'one' })
  expect(await viaD1.all('select id from notes')).toEqual([{ id: 1 }])
})

test('a batch is all or none', async () => {
  const db = testDatabase({ sql: ['create table t (id integer primary key)'] })
  const ok = db.prepare('insert into t (id) values (?)').bind(1)
  const clash = db.prepare('insert into t (id) values (?)').bind(1)
  await expect(db.batch([ok, clash])).rejects.toThrow()
  expect(await db.all('select * from t')).toEqual([])
})

test('a migrations folder is applied in name order', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kithtown-'))
  writeFileSync(join(dir, '0002_more.sql'), 'alter table things add column size integer;')
  writeFileSync(join(dir, '0001_things.sql'), 'create table things (id text primary key);')
  const db = testDatabase({ migrations: dir })
  await db.run('insert into things (id, size) values (?, ?)', 'x', 3)
  expect(await db.first('select * from things')).toEqual({ id: 'x', size: 3 })
})

test('sign-in tables are there by default', async () => {
  const db = testDatabase()
  expect(await db.all('select * from sessions')).toEqual([])
})

test('helpers', async () => {
  expect(parseJson('{"a":1}')).toEqual({ a: 1 })
  expect(parseJson('{')).toBeNull()
  expect(sitePath('/a?b#c', '/')).toBe('/a?b#c')
  expect(sitePath('//evil.test', '/')).toBe('/')
  expect(sitePath('//[', '/')).toBe('/')
  for (const raw of ['/.//evil.test', '/..//evil.test', '/%2e//evil.test', '/./\\evil.test'])
    expect(sitePath(raw, '/')).toBe('/')
  const res = json({ ok: true }, 201, ['a=b'])
  expect(res.status).toBe(201)
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(res.headers.get('set-cookie')).toBe('a=b')
})
