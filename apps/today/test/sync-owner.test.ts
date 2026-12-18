/**
 * 几台 Mac 谁来同步（task-4wcw1 规格第 12 节）：库里 .canvas-tasks/同步.json 写着哪台；没有文件时第一台写上自己，
 * 另一台看到写的不是自己就不同步，在那台上打开「由本机同步」就改成它，原来那台重读后自己停。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TaskVault } from '@cn/tasks-vault'
import { OWNER_PATH, parseOwner, SyncOwner } from '../src/main/sync-owner'

let root: string
let a: TaskVault
let b: TaskVault
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'ct-owner-'))
  writeFileSync(join(root, '待办.md'), '- [ ] 一条\n')
  // 同一个库两台 Mac（Git 同步后看到的是同一个文件，这里直接共用一个文件夹）
  a = new TaskVault(root)
  b = new TaskVault(root)
  await a.scan()
  await b.scan()
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const owner = () => parseOwner(readFileSync(join(root, OWNER_PATH), 'utf8'))

it('没有文件：两台都算由本机同步；第一台同步时写上自己，另一台重读后停', async () => {
  const mac = new SyncOwner({ device: 'MacBook', deviceId: 'A' })
  const mini = new SyncOwner({ device: 'Mac mini', deviceId: 'B' })
  expect(await mac.load(a)).toBe(false)
  expect(await mini.load(b)).toBe(false)
  expect(mac.mine()).toBe(true)
  expect(mini.mine()).toBe(true)

  await mac.claimIfFree()
  expect(owner()).toMatchObject({ device: 'MacBook', deviceId: 'A' })
  // 另一台拉下来重读：不再由它同步，load 说「变了」
  expect(await mini.load(b)).toBe(true)
  expect(mini.state()).toEqual({ mine: false, me: 'Mac mini', device: 'MacBook' })
  // 写过了再 claimIfFree 不改
  await mini.claimIfFree()
  expect(owner()).toMatchObject({ deviceId: 'A' })
})

it('在另一台打开「由本机同步」：改成它，原来那台重读后停；关掉后谁都不同步', async () => {
  const mac = new SyncOwner({ device: 'MacBook', deviceId: 'A' })
  const mini = new SyncOwner({ device: 'Mac mini', deviceId: 'B' })
  await mac.load(a)
  await mac.claimIfFree()
  await mini.load(b)
  expect(mini.mine()).toBe(false)

  expect(await mini.set(true)).toEqual({ mine: true, me: 'Mac mini', device: 'Mac mini' })
  expect(owner()).toMatchObject({ device: 'Mac mini', deviceId: 'B' })
  expect(await mac.load(a)).toBe(true)
  expect(mac.state()).toEqual({ mine: false, me: 'MacBook', device: 'Mac mini' })

  expect(await mini.set(false)).toEqual({ mine: false, me: 'Mac mini', device: null })
  await mac.load(a)
  expect(mac.mine()).toBe(false)
  // 关掉以后 claimIfFree 不抢（文件在，只是写着 null）
  await mac.claimIfFree()
  expect(owner()).toMatchObject({ device: null, deviceId: null })
})

it('文件坏了当没有：由本机同步', () => {
  expect(parseOwner('{oops')).toBeNull()
  expect(parseOwner(null)).toBeNull()
  expect(parseOwner('{"device":"MacBook"}')).toEqual({ device: 'MacBook', deviceId: null, at: '' })
})
