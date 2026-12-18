import Foundation
import XCTest

@testable import RemindersCore

/// task-4wcw1：取的时候带重复规则和外部编号、写重复规则、别的列表新加的（未收入）、重复的提醒打勾后的四种变法、日历双向同步的读写命令
final class SyncTests: XCTestCase {
  var dir: URL!
  var lines: [String] = []
  var server: Server!
  var mem: MemoryStore!

  override func setUpWithError() throws {
    dir = FileManager.default.temporaryDirectory.appendingPathComponent("ct-sync-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    mem = MemoryStore(path: dir.appendingPathComponent("rem.json").path, now: { 1_795_300_000_000 })
    lines = []
    server = Server(store: mem, emit: { [unowned self] in self.lines.append($0) })
  }

  override func tearDownWithError() throws {
    try? FileManager.default.removeItem(at: dir)
  }

  func result(_ obj: [String: Any]) throws -> [String: Any] {
    let data = try JSONSerialization.data(withJSONObject: obj)
    let before = lines.count
    server.handle(String(data: data, encoding: .utf8)!)
    let a = lines[before...].compactMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }.first { $0["id"] != nil }!
    XCTAssertEqual(a["ok"] as? Bool, true, "没成：\(a)")
    return a["result"] as? [String: Any] ?? [:]
  }

  func connect() throws -> String {
    _ = try result(["id": 1, "cmd": "request"])
    let r = try result(["id": 2, "cmd": "ensureList", "title": "画布今日"])
    return (r["list"] as! [String: Any])["id"] as! String
  }

  let daily: [String: Any] = ["freq": "daily", "interval": 1]

  func items(_ list: String) throws -> [[String: Any]] {
    try result(["id": 9, "cmd": "fetch", "list": list])["items"] as! [[String: Any]]
  }

  func testFetchCarriesRulesAndExternal() throws {
    let list = try connect()
    _ = try result(["id": 3, "cmd": "save", "list": list, "create": [["key": "a", "fields": ["title": "吃药", "due": "2026-12-18 08:00", "rules": [daily]]]]])
    let it = try items(list)[0]
    XCTAssertEqual((it["rules"] as! [[String: Any]]).first?["freq"] as? String, "daily")
    XCTAssertNotNil(it["external"] as? String)
    // 改成不重复
    _ = try result(["id": 4, "cmd": "save", "list": list, "update": [["rid": it["rid"]!, "fields": ["rules": []]]]])
    XCTAssertEqual((try items(list)[0]["rules"] as! [Any]).count, 0)
  }

  func testRecentInOtherLists() throws {
    let list = try connect()
    let other = try result(["id": 3, "cmd": "ensureList", "title": "提醒"])
    let oid = (other["list"] as! [String: Any])["id"] as! String
    _ = try result(["id": 4, "cmd": "save", "list": oid, "create": [["key": "x", "fields": ["title": "买牛奶"]]]])
    let r = try result(["id": 5, "cmd": "recent", "exclude": list, "since": 0])["items"] as! [[String: Any]]
    XCTAssertEqual(r.count, 1)
    XCTAssertEqual(r[0]["listTitle"] as? String, "提醒")
    XCTAssertEqual((try result(["id": 6, "cmd": "recent", "exclude": list, "since": 1_795_300_000_001])["items"] as! [Any]).count, 0)
  }

  /// 四种变法各走一遍：勾掉一条每天的
  func testRepeatModes() throws {
    for mode in ["A", "B", "C", "D"] {
      setUp()
      try setUpWithError()
      let list = try connect()
      mem.state.repeatMode = mode
      _ = try result(["id": 3, "cmd": "save", "list": list, "create": [["key": "a", "fields": ["title": "吃药", "due": "2026-12-18 08:00", "url": "canvas-today://task/abc123", "rules": [daily]]]]])
      _ = try result(["id": 4, "cmd": "test.external", "op": "complete", "task": "abc123"])
      let all = try items(list)
      let open = all.filter { $0["completed"] as? Bool == false }
      let done = all.filter { $0["completed"] as? Bool == true }
      switch mode {
      case "A":
        XCTAssertEqual(open.count, 1)
        XCTAssertEqual(open[0]["due"] as? String, "2026-12-19 08:00")
        XCTAssertEqual(done.count, 1)
      case "B":
        XCTAssertEqual(open.count, 1)
        XCTAssertEqual(open[0]["due"] as? String, "2026-12-19 08:00")
        XCTAssertEqual(open[0]["url"] as? String, "canvas-today://task/abc123")
        XCTAssertEqual((open[0]["rules"] as! [Any]).count, 1)
        XCTAssertEqual(done.count, 1)
        XCTAssertNotEqual(open[0]["rid"] as? String, done[0]["rid"] as? String)
      case "C":
        XCTAssertEqual(open.count, 0)
        XCTAssertEqual(done.count, 1)
      default:
        XCTAssertEqual(open.count, 1)
        XCTAssertEqual(open[0]["due"] as? String, "2026-12-19 08:00")
        XCTAssertEqual(done.count, 0)
      }
      try tearDownWithError()
    }
  }

  func testRecurNext() {
    XCTAssertEqual(Recur.next(Rule(freq: "weekly", interval: 1, days: [RuleDay(day: 6, week: 0)]), after: "2026-12-18"), "2026-12-25")
    XCTAssertEqual(Recur.next(Rule(freq: "weekly", interval: 1, days: [RuleDay(day: 2, week: 0), RuleDay(day: 4, week: 0)]), after: "2026-12-21"), "2026-12-23")
    XCTAssertEqual(Recur.next(Rule(freq: "monthly", interval: 1, monthDays: [15]), after: "2026-12-15"), "2027-01-15")
    XCTAssertEqual(Recur.next(Rule(freq: "yearly", interval: 1), after: "2026-12-18"), "2027-12-18")
  }

  func calConnect() throws -> String {
    _ = try result(["id": 1, "cmd": "calRequest"])
    let r = try result(["id": 2, "cmd": "calEnsure", "title": "画布今日"])
    return (r["calendar"] as! [String: Any])["id"] as! String
  }

  func testCalendarWriteRead() throws {
    let cal = try calConnect()
    // 再要一次是同一个
    XCTAssertEqual(try calConnect(), cal)
    let c = try result([
      "id": 3, "cmd": "calSave", "calendar": cal,
      "create": [["key": "7g7p9a", "fields": ["title": "组会", "allDay": false, "start": "2026-12-18T14:00", "end": "2026-12-18T15:00", "location": "3 号楼", "url": "canvas-today://event/7g7p9a", "rules": [["freq": "weekly", "interval": 1, "days": [["day": 6, "week": 0]]]]]]],
    ])
    let eid = (c["created"] as! [String: Any])["7g7p9a"] as! String
    var got = try result(["id": 4, "cmd": "calItems", "calendar": cal, "from": "2026-12-01", "to": "2027-12-31"])["items"] as! [[String: Any]]
    XCTAssertEqual(got.count, 1)
    XCTAssertEqual(got[0]["url"] as? String, "canvas-today://event/7g7p9a")
    // 显示用的摊开：12-18、12-25 两次
    var ev = try result(["id": 5, "cmd": "events", "from": "2026-12-18", "to": "2026-12-31"])["events"] as! [[String: Any]]
    XCTAssertEqual(ev.map { $0["start"] as! String }, ["2026-12-18T14:00", "2026-12-25T14:00"])
    // 只改 12-25 那一次
    _ = try result(["id": 6, "cmd": "calSave", "calendar": cal, "update": [["eid": eid, "occurrence": "2026-12-25", "span": "this", "fields": ["start": "2026-12-25T16:00", "end": "2026-12-25T17:00"]]]])
    got = try result(["id": 7, "cmd": "calItems", "calendar": cal, "from": "2026-12-01", "to": "2027-12-31"])["items"] as! [[String: Any]]
    XCTAssertEqual(got.count, 2)
    XCTAssertEqual(got.first { $0["occurrence"] as? String == "2026-12-25" }?["start"] as? String, "2026-12-25T16:00")
    ev = try result(["id": 8, "cmd": "events", "from": "2026-12-18", "to": "2026-12-31"])["events"] as! [[String: Any]]
    XCTAssertEqual(ev.map { $0["start"] as! String }, ["2026-12-18T14:00", "2026-12-25T16:00"])
    // 按编号找，不受日期范围限制
    XCTAssertEqual((try result(["id": 9, "cmd": "calGet", "eids": [eid]])["items"] as! [Any]).count, 1)
    // 删整个系列
    _ = try result(["id": 10, "cmd": "calRemove", "items": [["eid": eid, "span": "future"]]])
    XCTAssertEqual((try result(["id": 11, "cmd": "calItems", "calendar": cal, "from": "2026-12-01", "to": "2027-12-31"])["items"] as! [Any]).count, 0)
  }

  func testCalendarGoneAndNoICloud() throws {
    let cal = try calConnect()
    _ = try result(["id": 3, "cmd": "test.external", "op": "calDrop", "calendar": cal])
    let data = try JSONSerialization.data(withJSONObject: ["id": 4, "cmd": "calItems", "calendar": cal, "from": "2026-12-01", "to": "2026-12-31"])
    server.handle(String(data: data, encoding: .utf8)!)
    XCTAssertTrue(lines.last!.contains("calendarGone"))
    mem.state.calIcloud = false
    mem.state.calendars = []
    let r = try result(["id": 5, "cmd": "calEnsure", "title": "画布今日"])
    XCTAssertTrue(r["calendar"] is NSNull)
  }
}
