# 重現：雙欄 + 圖內小標籤 + 三欄表格 + 小節標題緊接段落
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, Frame, Table, TableStyle
from reportlab.lib.styles import ParagraphStyle
W, H = letter
c = canvas.Canvas("sample2.pdf", pagesize=letter)
body = ParagraphStyle("b", fontName="Times-Roman", fontSize=9.5, leading=11.5, alignment=4)
cap = ParagraphStyle("c", parent=body, fontSize=8.5, leading=10)
head = ParagraphStyle("h", fontName="Times-Bold", fontSize=10.5, leading=13, spaceBefore=4)
L, R, CW = 54, W / 2 + 9, W / 2 - 63
# ---- 左欄：圖 3（時間軸 + 小標籤）
y0 = H - 140
c.setFont("Helvetica", 7)
for i, (top, bot, dt) in enumerate([("Report", "crash", "Day 1"), ("Production", "workload", "Day 2"), ("Try patches;", "send trace", "Day 3-33 (25 emails)"), ("Fix; explain", "plausible cause", "Day 34")]):
    x = L + 30 + i * 62
    c.drawCentredString(x, y0 + 30, top); c.drawCentredString(x, y0 + 22, bot)
    c.drawCentredString(x, y0 - 4, dt)
    c.circle(x, y0 + 8, 4)
for i, (top, bot) in enumerate([("Ask for", "reprod."), ("Ask for sched", "tree dump"), ("Debug w/ trace;", "share patches"), ("Merge w/o", "test or reprod.")]):
    x = L + 30 + i * 62
    c.drawCentredString(x, y0 + 14 - 30, top) if False else None
c.line(L + 10, y0 + 8, L + CW, y0 + 8)
f = Frame(L, 60, CW, y0 - 70, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
txt = ("instance, Bug #1 is triggered only if a kthread's synchronous wakeup happens during a narrow, transient window when the waker's runqueue contains more queued than runnable tasks. "
       "Current tests focus on specifying userspace events to trigger the scheduler, overlooking many crucial events that originate from the kernel or hardware. ") * 4
f.addFromList([Paragraph("<b>Figure 3:</b> Timeline of a production scheduler bug (bbce3de): weeks of remote debugging without a confirmed reproducer. No test was added to prevent future regressions.", cap),
               Paragraph(txt, body)], c)
# ---- 右欄：表 1 + 標題 + 段落
data = [["Type", "Responsibilities", "#Bugs"],
        ["Core", "Skeleton and orchestration among sched classes", "108"],
        ["Topology", "Builds the hierarchy of scheduling domains", "10"],
        ["Account", "CPU time accounting and cgroup CPU statistics", "9"],
        ["Fair", "Fair scheduling via vruntime and load balancing", "106"],
        ["RT", "Fixed-priority real-time scheduling", "9"],
        ["Deadline", "Earliest deadline wins scheduling", "25"]]
t = Table(data, colWidths=[44, 150, 30])
t.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), "Times-Roman", 7.5), ("FONT", (0, 0), (-1, 0), "Times-Bold", 7.5),
                       ("LINEABOVE", (0, 0), (-1, 0), 0.8, "black"), ("LINEBELOW", (0, 0), (-1, 0), 0.5, "black"),
                       ("LINEBELOW", (0, -1), (-1, -1), 0.8, "black"), ("TOPPADDING", (0, 0), (-1, -1), 0.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 0.5)]))
f2 = Frame(R, 60, CW, H - 120, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
f2.addFromList([t, Paragraph("<b>Table 1:</b> Logical components. The per-component bug counts exceed the total because one commit can affect multiple components.", cap),
                Paragraph("3 Characterization Study", ParagraphStyle("h1", parent=head, fontSize=12, leading=15)),
                Paragraph("In this section, we present key findings from our scheduler bug analysis. Do some components contain more bugs? How long do bugs exist in the kernel? How hard are they to observe? " * 2, body),
                Paragraph("3.1 Methodology and Limitations", head),
                Paragraph("In this section, we give a brief description of how we collect the bugs and discuss the limitations of our methodology. " * 3, body)], c)
c.save()
