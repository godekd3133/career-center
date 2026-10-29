import SwiftUI
import UIKit
import WidgetKit

// 앱(CareerWidgetPlugin)이 App Group에 써 둔 요약을 읽어 홈 화면에 보여 준다.
// 요약 모양은 apps/web/src/lib/widget.ts의 WidgetSummary와 같다.

private let appGroup = "group.app.careercenter.mobile"
private let summaryKey = "widget.summary"
private let avatarFile = "widget-avatar.png"
private let brand = Color(red: 0x7C / 255, green: 0x5C / 255, blue: 0xFF / 255)

struct Summary: Decodable {
    struct Task: Decodable {
        let title: String
        let href: String
        /// D-day 할 일이면 면접 날짜. 제목 앞 D-n은 위젯이 이 날짜로 센다
        let date: String?

        var label: String {
            guard let date, let d = daysLeft(date), d >= 0 else { return title }
            return "\(ddayLabel(d)) \(title)"
        }
    }
    struct Interview: Decodable { let company: String; let date: String; let href: String }
    let task: Task?
    let interview: Interview?
    let newJobs: Int
    let look: String
    let stage: Int
    let level: Int
    let stageName: String

    static func load() -> Summary? {
        guard let raw = UserDefaults(suiteName: appGroup)?.string(forKey: summaryKey), let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Summary.self, from: data)
    }

    static let preview = Summary(
        task: Task(title: "카카오 첫 모의면접", href: "#/today", date: nil),
        interview: Interview(company: "카카오", date: "2026-10-21", href: "#/today"),
        newJobs: 3, look: "a", stage: 2, level: 8, stageName: "면접 도전자"
    )
}

/// 면접까지 남은 날 (오늘이면 0). 날이 바뀌어도 맞도록 위젯이 직접 센다
func daysLeft(_ iso: String, now: Date = Date()) -> Int? {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    guard let day = f.date(from: iso) else { return nil }
    let cal = Calendar.current
    return cal.dateComponents([.day], from: cal.startOfDay(for: now), to: cal.startOfDay(for: day)).day
}

func ddayLabel(_ days: Int) -> String { days == 0 ? "D-Day" : "D-\(days)" }

/// 위젯이 여는 앱 화면: careercenter://widget/<경로>
func appURL(_ route: String) -> URL { URL(string: "careercenter://widget/\(route)")! }

/// "#/goal/abc" → "goal/abc"
func route(of href: String) -> String { href.replacingOccurrences(of: "#/", with: "") }

struct Entry: TimelineEntry {
    let date: Date
    let summary: Summary?
    let avatar: UIImage?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), summary: .preview, avatar: nil) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(context.isPreview ? Entry(date: Date(), summary: Summary.load() ?? .preview, avatar: loadAvatar()) : current())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        // 자정이 지나면 D-day를 다시 센다. 내용이 바뀌면 앱이 바로 다시 그리게 한다
        let midnight = Calendar.current.startOfDay(for: Date().addingTimeInterval(86_400))
        let entries = [current(), Entry(date: midnight, summary: Summary.load(), avatar: loadAvatar())]
        completion(Timeline(entries: entries, policy: .after(midnight)))
    }

    private func current() -> Entry { Entry(date: Date(), summary: Summary.load(), avatar: loadAvatar()) }

    private func loadAvatar() -> UIImage? {
        guard let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) else { return nil }
        return UIImage(contentsOfFile: folder.appendingPathComponent(avatarFile).path)
    }
}

// MARK: - 화면

struct Hamster: View {
    let image: UIImage?
    var body: some View {
        if let image {
            Image(uiImage: image).resizable().scaledToFit()
        } else {
            Circle().fill(brand.opacity(0.15))
        }
    }
}

struct LevelBadge: View {
    let summary: Summary
    var body: some View {
        Text("Lv.\(summary.level)")
            .font(.system(size: 12, weight: .heavy, design: .rounded))
            .foregroundColor(.white)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(Capsule().fill(brand))
    }
}

struct SmallView: View {
    let entry: Entry
    var body: some View {
        if let s = entry.summary {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .top, spacing: 6) {
                    Hamster(image: entry.avatar).frame(width: 54, height: 66)
                    VStack(alignment: .leading, spacing: 4) {
                        LevelBadge(summary: s)
                        if let i = s.interview, let d = daysLeft(i.date), d >= 0 {
                            Text(ddayLabel(d)).font(.system(size: 17, weight: .heavy, design: .rounded)).foregroundColor(brand)
                        } else if s.newJobs > 0 {
                            Text("새 공고 \(s.newJobs)개").font(.system(size: 12, weight: .bold)).foregroundColor(brand)
                        }
                    }
                    Spacer(minLength: 0)
                }
                Spacer(minLength: 0)
                Text("오늘 할 일").font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary)
                Text(s.task?.label ?? "오늘 할 일을 다 했어요")
                    .font(.system(size: 14, weight: .bold))
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            EmptyView_()
        }
    }
}

struct MediumView: View {
    let entry: Entry
    var body: some View {
        if let s = entry.summary {
            HStack(spacing: 14) {
                VStack(spacing: 6) {
                    Hamster(image: entry.avatar).frame(width: 84, height: 100)
                    LevelBadge(summary: s)
                }
                VStack(alignment: .leading, spacing: 0) {
                    Link(destination: appURL("today")) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("오늘 할 일").font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary)
                            Text(s.task?.label ?? "오늘 할 일을 다 했어요")
                                .font(.system(size: 15, weight: .bold))
                                .lineLimit(2)
                                .minimumScaleFactor(0.85)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    Spacer(minLength: 6)
                    if let i = s.interview, let d = daysLeft(i.date), d >= 0 {
                        Link(destination: appURL(route(of: i.href))) {
                            Row(label: "\(i.company) 면접", value: ddayLabel(d), strong: d <= 7)
                        }
                        Spacer(minLength: 4)
                    }
                    Link(destination: appURL("inbox")) {
                        Row(label: "나와 맞는 새 공고", value: s.newJobs > 0 ? "\(s.newJobs)개" : "아직 없어요", strong: s.newJobs > 0)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        } else {
            EmptyView_()
        }
    }
}

struct Row: View {
    let label: String
    let value: String
    let strong: Bool
    var body: some View {
        HStack {
            Text(label).font(.system(size: 12, weight: .medium)).foregroundColor(.secondary).lineLimit(1)
            Spacer(minLength: 6)
            Text(value).font(.system(size: 13, weight: .heavy, design: .rounded)).foregroundColor(strong ? brand : .primary)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(RoundedRectangle(cornerRadius: 10).fill(brand.opacity(0.08)))
    }
}

/// 앱을 한 번도 열지 않았을 때
struct EmptyView_: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("커리어센터").font(.system(size: 13, weight: .heavy)).foregroundColor(brand)
            Text("앱을 열면 오늘 할 일이 여기에 보여요").font(.system(size: 13, weight: .semibold)).lineLimit(3)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct CareerWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        let content = Group {
            if family == .systemMedium { MediumView(entry: entry) } else { SmallView(entry: entry) }
        }
        .widgetURL(appURL("today"))
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(for: .widget) { Color(UIColor.systemBackground) }
        } else {
            content.padding(16).background(Color(UIColor.systemBackground))
        }
    }
}

struct CareerWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CareerWidget", provider: Provider()) { entry in
            CareerWidgetView(entry: entry)
        }
        .configurationDisplayName("오늘의 커리어센터")
        .description("오늘 할 일과 면접 D-day, 새 공고를 한눈에 봐요.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct CareerWidgetBundle: WidgetBundle {
    var body: some Widget { CareerWidget() }
}
