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
    /// 오늘의 추천 공고. 새 공고가 먼저, 그 안에서는 잘 맞는 순서
    struct Job: Decodable, Identifiable {
        let id: String
        let company: String
        let role: String
        let reason: String
        let deadline: String?
        let isNew: Bool
        let strong: Bool
        let color: String
    }
    let task: Task?
    let interview: Interview?
    let newJobs: Int
    let look: String
    let stage: Int
    let level: Int
    let stageName: String
    /// 예전 앱이 쓴 요약에는 없다
    let jobs: [Job]?
    /// 티 안 나게 알리기. 앱이 회사 이름, 면접, 공고를 빼고 넘긴다. 공고 자리에는 중립 문구를 보인다
    var discreet: Bool? = nil
    var isDiscreet: Bool { discreet == true }

    static func load() -> Summary? {
        guard let raw = UserDefaults(suiteName: appGroup)?.string(forKey: summaryKey), let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Summary.self, from: data)
    }

    static let preview = Summary(
        task: Task(title: "카카오 첫 모의면접", href: "#/today", date: nil),
        interview: Interview(company: "카카오", date: "2026-10-21", href: "#/today"),
        newJobs: 3, look: "a", stage: 2, level: 8, stageName: "면접 도전자",
        jobs: [
            Job(id: "p1", company: "토스", role: "Frontend Engineer", reason: "React와 TypeScript를 써요", deadline: nil, isNew: true, strong: true, color: "#3182F6"),
            Job(id: "p2", company: "카카오", role: "웹 프론트엔드 개발자", reason: "관심 직무와 같아요", deadline: "2026-10-25", isNew: true, strong: false, color: "#FEE500"),
            Job(id: "p3", company: "당근", role: "Software Engineer, Frontend", reason: "신입도 지원할 수 있어요", deadline: nil, isNew: false, strong: false, color: "#FF6F0F"),
            Job(id: "p4", company: "네이버", role: "FE 개발", reason: "Next.js 경험을 찾아요", deadline: "2026-10-31", isNew: false, strong: false, color: "#03C75A"),
        ]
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
                VStack(alignment: .leading, spacing: 6) {
                    Link(destination: appURL("today")) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("오늘 할 일").font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary)
                            Text(s.task?.label ?? "오늘 할 일을 다 했어요")
                                .font(.system(size: 15, weight: .bold))
                                .foregroundColor(.primary)
                                .lineLimit(2)
                                .minimumScaleFactor(0.85)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    Spacer(minLength: 0)
                    if let i = s.interview, let d = daysLeft(i.date), d >= 0 {
                        Link(destination: appURL(route(of: i.href))) {
                            Row(label: "\(i.company) 면접", value: ddayLabel(d), strong: d <= 7)
                        }
                    }
                    // 새 공고 알림이 없어도 추천 공고가 있으면 그중 첫 번째를 보여 준다
                    if s.isDiscreet {
                        EmptyView()
                    } else if s.newJobs > 0 {
                        Link(destination: appURL("inbox")) {
                            Row(label: "나와 맞는 새 공고", value: "\(s.newJobs)개", strong: true)
                        }
                    } else if let top = s.jobs?.first {
                        Link(destination: jobURL(top.id)) {
                            Row(label: top.isNew ? "새 공고" : "추천 공고", value: top.company, strong: top.isNew)
                        }
                    } else {
                        Link(destination: appURL("jobs")) {
                            Row(label: "나와 맞는 공고", value: "찾아보기", strong: false)
                        }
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
            Text(value).font(.system(size: 13, weight: .heavy, design: .rounded)).foregroundColor(strong ? brand : .primary).lineLimit(1)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(RoundedRectangle(cornerRadius: 12).fill(brand.opacity(0.07)))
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
        WidgetFrame {
            switch family {
            case .systemMedium: MediumView(entry: entry)
            case .systemLarge, .systemExtraLarge: LargeTodayView(entry: entry)
            default:
                if #available(iOSApplicationExtension 16.0, *), isAccessory(family) {
                    TodayAccessoryView(entry: entry)
                } else {
                    SmallView(entry: entry)
                }
            }
        }
        .widgetURL(appURL("today"))
    }
}

func isAccessory(_ family: WidgetFamily) -> Bool {
    if #available(iOSApplicationExtension 16.0, *) {
        return family == .accessoryCircular || family == .accessoryRectangular || family == .accessoryInline
    }
    return false
}

/// 홈 화면 위젯은 흰 바탕, 잠금 화면 위젯은 시스템이 칠하는 바탕
struct WidgetFrame<Content: View>: View {
    @Environment(\.widgetFamily) var family
    @ViewBuilder let content: () -> Content
    var body: some View {
        let accessory = isAccessory(family)
        if #available(iOSApplicationExtension 17.0, *) {
            content().containerBackground(for: .widget) { accessory ? Color.clear : Color(UIColor.systemBackground) }
        } else if accessory {
            content()
        } else {
            content().padding(16).background(Color(UIColor.systemBackground))
        }
    }
}

/// 큰 크기: 햄스터를 크게, 오늘 할 일과 면접, 추천 공고 두 개
struct LargeTodayView: View {
    let entry: Entry
    var body: some View {
        if let s = entry.summary {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .bottom, spacing: 12) {
                    Hamster(image: entry.avatar).frame(width: 116, height: 136)
                    VStack(alignment: .leading, spacing: 6) {
                        LevelBadge(summary: s)
                        Text(s.stageName).font(.system(size: 13, weight: .semibold)).foregroundColor(.secondary)
                        if let i = s.interview, let d = daysLeft(i.date), d >= 0 {
                            Text(ddayLabel(d)).font(.system(size: 34, weight: .heavy, design: .rounded)).foregroundColor(brand)
                            Text("\(i.company) 면접").font(.system(size: 13, weight: .bold)).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                }
                Link(destination: appURL(route(of: s.task?.href ?? "#/today"))) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("오늘 할 일").font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary)
                        Text(s.task?.label ?? "오늘 할 일을 다 했어요")
                            .font(.system(size: 16, weight: .bold))
                            .foregroundColor(.primary)
                            .lineLimit(2)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 9)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 14).fill(brand.opacity(0.07)))
                }
                if let jobs = s.jobs, !jobs.isEmpty {
                    Spacer(minLength: 0)
                    Text("오늘의 추천 공고").font(.system(size: 12, weight: .heavy)).foregroundColor(.secondary)
                    VStack(spacing: 6) {
                        ForEach(jobs.prefix(2)) { JobRow(job: $0, compact: true) }
                    }
                } else {
                    Spacer(minLength: 0)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            EmptyView_()
        }
    }
}

/// 잠금 화면: 동그라미는 D-day나 레벨, 네모는 오늘 할 일, 한 줄은 가장 급한 것
@available(iOSApplicationExtension 16.0, *)
struct TodayAccessoryView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        let s = entry.summary
        let next: (Summary.Interview, Int)? = s?.interview.flatMap { i in daysLeft(i.date).flatMap { $0 >= 0 ? (i, $0) : nil } }
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                if let (i, d) = next {
                    VStack(spacing: 0) {
                        Text(d == 0 ? "오늘" : "D-\(d)").font(.system(size: 17, weight: .heavy, design: .rounded)).minimumScaleFactor(0.7)
                        Text(i.company).font(.system(size: 10, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.6)
                    }
                    .padding(4)
                } else {
                    VStack(spacing: 0) {
                        Text("Lv").font(.system(size: 10, weight: .semibold))
                        Text("\(s?.level ?? 1)").font(.system(size: 20, weight: .heavy, design: .rounded))
                    }
                }
            }
        case .accessoryInline:
            if let (i, d) = next {
                Text("\(ddayLabel(d)) \(i.company) 면접")
            } else if let t = s?.task {
                Text("오늘 할 일 \(t.label)")
            } else {
                Text("오늘 할 일을 다 했어요")
            }
        default:
            VStack(alignment: .leading, spacing: 1) {
                Text("오늘 할 일").font(.system(size: 12, weight: .semibold)).widgetAccentable()
                Text(s?.task?.label ?? (s == nil ? "앱을 열면 보여요" : "오늘 할 일을 다 했어요"))
                    .font(.system(size: 14, weight: .bold))
                    .lineLimit(2)
                if let (i, d) = next {
                    Text("\(i.company) 면접 \(ddayLabel(d))").font(.system(size: 12)).lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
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
        .supportedFamilies(withLockScreen([.systemSmall, .systemMedium, .systemLarge]))
    }
}

// MARK: - 오늘의 추천 공고

/// "#3182F6" → Color. 읽지 못하면 앱 색
func hexColor(_ hex: String) -> Color {
    let h = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    guard h.count == 6, let v = UInt32(h, radix: 16) else { return brand }
    return Color(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
}

/// 공고 카드를 누르면 앱의 공고 화면에서 그 공고를 연다
func jobURL(_ id: String) -> URL {
    appURL("jobs/\(id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? id)")
}

struct CompanyDot: View {
    let job: Summary.Job
    var size: CGFloat = 30
    var body: some View {
        ZStack {
            Circle().fill(hexColor(job.color))
            Text(String(job.company.prefix(1)))
                .font(.system(size: size * 0.45, weight: .heavy, design: .rounded))
                .foregroundColor(.white)
        }
        .frame(width: size, height: size)
    }
}

struct JobTags: View {
    let job: Summary.Job
    var body: some View {
        HStack(spacing: 4) {
            if job.isNew { Tag(text: "새 공고", strong: true) }
            if let deadline = job.deadline, let d = daysLeft(deadline), d >= 0, d <= 14 {
                Tag(text: d == 0 ? "오늘 마감" : "D-\(d)", strong: d <= 3)
            }
            if job.strong && !job.isNew { Tag(text: "잘 맞아요", strong: false) }
        }
    }
}

struct Tag: View {
    let text: String
    let strong: Bool
    var body: some View {
        Text(text)
            .font(.system(size: 10, weight: .bold))
            .foregroundColor(strong ? .white : brand)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Capsule().fill(strong ? brand : brand.opacity(0.12)))
            .fixedSize()
    }
}

/// 중간 크기: 카드 두 장을 나란히
struct JobCard: View {
    let job: Summary.Job
    var body: some View {
        Link(destination: jobURL(job.id)) {
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 6) {
                    CompanyDot(job: job, size: 24)
                    Text(job.company).font(.system(size: 12, weight: .semibold)).foregroundColor(.secondary).lineLimit(1)
                }
                Text(job.role)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundColor(.primary)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
                Spacer(minLength: 0)
                JobTags(job: job)
            }
            .padding(10)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(RoundedRectangle(cornerRadius: 14).fill(brand.opacity(0.07)))
        }
    }
}

/// 큰 크기: 한 줄에 공고 하나
struct JobRow: View {
    let job: Summary.Job
    /// 짧게: 이유 줄을 빼고 한 줄 높이로 (다른 내용과 함께 놓일 때)
    var compact = false
    var body: some View {
        Link(destination: jobURL(job.id)) {
            HStack(spacing: 10) {
                CompanyDot(job: job, size: compact ? 28 : 34)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(job.company)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(.secondary)
                            .lineLimit(1)
                            .layoutPriority(-1)
                        JobTags(job: job)
                    }
                    Text(job.role).font(.system(size: compact ? 13 : 14, weight: .bold)).foregroundColor(.primary).lineLimit(1)
                    if !compact && !job.reason.isEmpty {
                        Text(job.reason).font(.system(size: 11)).foregroundColor(.secondary).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, compact ? 7 : 8)
            .frame(maxWidth: .infinity, maxHeight: compact ? nil : .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 14).fill(brand.opacity(0.07)))
        }
    }
}

struct JobsHeader: View {
    let entry: Entry
    let jobs: [Summary.Job]
    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            Hamster(image: entry.avatar).frame(width: 34, height: 40)
            VStack(alignment: .leading, spacing: 1) {
                Text("오늘의 추천 공고").font(.system(size: 15, weight: .heavy))
                let fresh = jobs.filter(\.isNew).count
                Text(fresh > 0 ? "새로 올라온 공고 \(fresh)개가 있어요" : "나와 맞는 공고를 골랐어요")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundColor(.secondary)
            }
            Spacer(minLength: 0)
        }
    }
}

struct JobsWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        WidgetFrame {
            if #available(iOSApplicationExtension 16.0, *), isAccessory(family) {
                JobsAccessoryView(entry: entry)
            } else if let jobs = entry.summary?.jobs, !jobs.isEmpty {
                switch family {
                case .systemSmall: SmallJobView(entry: entry, job: jobs[0], fresh: jobs.filter(\.isNew).count)
                case .systemLarge:
                    VStack(alignment: .leading, spacing: 8) {
                        JobsHeader(entry: entry, jobs: jobs)
                        ForEach(jobs.prefix(4)) { JobRow(job: $0) }
                        if jobs.count < 4 { Spacer(minLength: 0) }
                    }
                case .systemExtraLarge:
                    // 아이패드: 두 줄로 여섯 장
                    VStack(alignment: .leading, spacing: 10) {
                        JobsHeader(entry: entry, jobs: jobs)
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                            ForEach(jobs.prefix(6)) { JobRow(job: $0).frame(height: 76) }
                        }
                        Spacer(minLength: 0)
                    }
                default:
                    VStack(alignment: .leading, spacing: 8) {
                        Text("오늘의 추천 공고").font(.system(size: 13, weight: .heavy))
                        HStack(spacing: 8) {
                            ForEach(jobs.prefix(2)) { JobCard(job: $0) }
                            if jobs.count < 2 { Spacer(minLength: 0) }
                        }
                    }
                }
            } else if entry.summary?.isDiscreet == true {
                VStack(alignment: .leading, spacing: 6) {
                    Text("오늘 메모").font(.system(size: 13, weight: .heavy)).foregroundColor(brand)
                    Text("앱을 열면 보여요").font(.system(size: 13, weight: .semibold)).lineLimit(3)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    Text("오늘의 추천 공고").font(.system(size: 13, weight: .heavy)).foregroundColor(brand)
                    Text(entry.summary == nil ? "앱을 열면 나와 맞는 공고가 여기에 보여요" : "관심 직무를 알려 주면 맞는 공고를 골라 드려요")
                        .font(.system(size: 13, weight: .semibold))
                        .lineLimit(3)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
        .widgetURL(appURL("jobs"))
    }
}

/// 작은 크기: 가장 잘 맞는 공고 하나를 크게
struct SmallJobView: View {
    let entry: Entry
    let job: Summary.Job
    let fresh: Int
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            // 회사 동그라미와 햄스터를 같은 높이 가운데에 맞춘다
            HStack(alignment: .center) {
                CompanyDot(job: job, size: 32)
                Spacer(minLength: 0)
                Hamster(image: entry.avatar).frame(width: 40, height: 48)
            }
            Spacer(minLength: 4)
            Text(job.company).font(.system(size: 12, weight: .semibold)).foregroundColor(.secondary).lineLimit(1)
            Text(job.role)
                .font(.system(size: 15, weight: .bold))
                .lineLimit(2)
                .minimumScaleFactor(0.8)
                .fixedSize(horizontal: false, vertical: true)
            JobTags(job: job).padding(.top, 3)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .widgetURL(jobURL(job.id))
    }
}

/// 잠금 화면: 네모는 가장 잘 맞는 새 공고, 한 줄은 새 공고 수
@available(iOSApplicationExtension 16.0, *)
struct JobsAccessoryView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry
    var body: some View {
        let jobs = entry.summary?.jobs ?? []
        let fresh = jobs.filter(\.isNew)
        let top = fresh.first ?? jobs.first
        let quiet = entry.summary?.isDiscreet == true
        switch family {
        case .accessoryInline:
            if quiet {
                Text("오늘 메모")
            } else if let top {
                Text(fresh.isEmpty ? "추천 공고 \(top.company)" : "새 공고 \(fresh.count)개 \(top.company)")
            } else {
                Text("추천 공고를 고르는 중이에요")
            }
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text(quiet ? "-" : "\(fresh.count)").font(.system(size: 20, weight: .heavy, design: .rounded))
                    Text(quiet ? "메모" : "새 공고").font(.system(size: 9, weight: .semibold))
                }
            }
            .widgetURL(appURL("jobs"))
        default:
            if let top {
                VStack(alignment: .leading, spacing: 1) {
                    Text(top.isNew ? "새 공고 \(top.company)" : "추천 공고 \(top.company)")
                        .font(.system(size: 12, weight: .semibold))
                        .widgetAccentable()
                        .lineLimit(1)
                    Text(top.role).font(.system(size: 14, weight: .bold)).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .widgetURL(jobURL(top.id))
            } else {
                Text(quiet ? "앱을 열면 보여요" : "앱을 열면 추천 공고가 보여요").font(.system(size: 13, weight: .semibold))
            }
        }
    }
}

struct JobsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "JobsWidget", provider: Provider()) { entry in
            JobsWidgetView(entry: entry)
        }
        .configurationDisplayName("오늘의 추천 공고")
        .description("새로 올라온 공고 중 나와 잘 맞는 것부터 보여 줘요.")
        .supportedFamilies(withLockScreen([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge]))
    }
}

/// 잠금 화면 위젯은 iOS 16부터
func withLockScreen(_ home: [WidgetFamily]) -> [WidgetFamily] {
    if #available(iOSApplicationExtension 16.0, *) { return home + [.accessoryCircular, .accessoryRectangular, .accessoryInline] }
    return home
}

@main
struct CareerWidgetBundle: WidgetBundle {
    var body: some Widget {
        CareerWidget()
        JobsWidget()
    }
}
