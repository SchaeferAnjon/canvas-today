import Foundation

/// 假提醒事项、假日历里算重复规则的下一次（真的由 EventKit 算）：每天、每周几、每月几号、每年，间隔 n。
/// 只给 MemoryStore 用：模拟「重复的提醒打勾后」和把重复日程摊成一次次
public enum Recur {
  static let utc = TimeZone(identifier: "UTC")!

  static func cal() -> Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = utc
    return c
  }

  static func date(_ day: String) -> Date? { Dates.date(local: String(day.prefix(10)) + "T00:00", tz: utc) }
  static func day(_ d: Date) -> String { String(Dates.local(d, tz: utc).prefix(10)) }

  /// 1 周日 … 7 周六（EKWeekday）
  static func weekday(_ d: Date) -> Int { cal().component(.weekday, from: d) }

  /// 这一天以后（不含）照规则的下一次；规则没有或写不出返回 nil
  public static func next(_ rule: Rule, after: String) -> String? {
    guard let d = date(after) else { return nil }
    let c = cal()
    let n = max(1, rule.interval)
    switch rule.freq {
    case "daily":
      return c.date(byAdding: .day, value: n, to: d).map(day)
    case "weekly":
      let days = (rule.days ?? []).map(\.day)
      if days.isEmpty { return c.date(byAdding: .day, value: 7 * n, to: d).map(day) }
      // 这一周后面还有的那天；没有了跳 n 周回到周的第一天再找
      for k in 1...(7 * n + 7) {
        guard let x = c.date(byAdding: .day, value: k, to: d) else { return nil }
        let weeks = k / 7
        if days.contains(weekday(x)) && (n == 1 || weeks % n == 0 || k < 7) { return day(x) }
      }
      return nil
    case "monthly":
      if let md = rule.monthDays?.first, md > 0 {
        var m = c.date(byAdding: .month, value: 0, to: d)!
        for _ in 0..<24 {
          var comp = c.dateComponents([.year, .month], from: m)
          comp.day = md
          if let x = c.date(from: comp), x > d, c.component(.day, from: x) == md { return day(x) }
          m = c.date(byAdding: .month, value: n, to: m)!
        }
        return nil
      }
      return c.date(byAdding: .month, value: n, to: d).map(day)
    case "yearly":
      return c.date(byAdding: .year, value: n, to: d).map(day)
    default:
      return nil
    }
  }

  /// from…to（都含）里照规则的每一天，从 start 那天起（最多 800 次）
  public static func days(_ rule: Rule, start: String, from: String, to: String) -> [String] {
    var out: [String] = []
    var cur = String(start.prefix(10))
    var k = 0
    while cur <= to, k < 800 {
      if cur >= from { out.append(cur) }
      if let end = rule.end?.count, k + 1 >= end { break }
      if let end = rule.end?.date, cur >= end { break }
      guard let nx = next(rule, after: cur) else { break }
      cur = nx
      k += 1
    }
    return out
  }

  /// 日子 + 天数
  public static func add(_ day: String, _ n: Int) -> String {
    guard let d = date(day), let x = cal().date(byAdding: .day, value: n, to: d) else { return day }
    return Recur.day(x)
  }

  /// 两个日子差几天
  public static func between(_ a: String, _ b: String) -> Int {
    guard let x = date(a), let y = date(b) else { return 0 }
    return cal().dateComponents([.day], from: x, to: y).day ?? 0
  }
}
