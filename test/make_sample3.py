# 重現使用者截圖中的元素：置中作者、粗體引導句、斜體框、程式碼、窄欄表格、圈圈數字
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, Frame, Table, TableStyle, Preformatted, KeepInFrame
from reportlab.lib.styles import ParagraphStyle
W, H = letter
c = canvas.Canvas("sample3.pdf", pagesize=letter)
body = ParagraphStyle("b", fontName="Times-Roman", fontSize=9.5, leading=11.5, alignment=4)
cap = ParagraphStyle("c", parent=body, fontSize=8.5, leading=10)
L, R, CW = 54, W / 2 + 9, W / 2 - 63
# 標題與作者（置中）
c.setFont("Times-Bold", 15); c.drawCentredString(W / 2, H - 60, "kSTEP: Characterization and Deterministic Testing of Linux CPU Scheduler Bugs")
c.setFont("Times-Roman", 11)
for x, n in [(150, "Tingjia Cao†"), (255, "Shawn (Wanxiang) Zhong†*"), (370, "Caeden Whitaker†"), (455, "Ke Han§")]:
    c.drawCentredString(x, H - 85, n)
c.drawCentredString(240, H - 100, "Andrea C. Arpaci-Dusseau†"); c.drawCentredString(380, H - 100, "Remzi H. Arpaci-Dusseau†")
c.drawCentredString(205, H - 117, "† University of Wisconsin-Madison"); c.drawCentredString(395, H - 117, "§ Purdue University")
# 左欄：程式碼 + 圖說 + 有圓圈數字的段落
code = """// Setup tasks: t1 runnable, t2: paused
t1, t2, t3 = task_create()x3; task_wakeup({t1, t3});
// Setup cgroup hierarchy: g0: {g1: {t1}}
cgroup_create({"/g0", "g0/g1", "g0/g2"});
cgroup_move_task("/g0/g1", {t1});
cgroup_set_weight({"/g0/g1", "/g0/g2"}, 15);
// Trigger bug
cgroup_destroy("/g0/g1");   // Bug: overflow vlag
task_wakeup(t2); tick_repeat(200);"""
f = Frame(L, 60, CW, H - 190, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
para_circ = ("<b>Bug #2: Month-long debugging without a reproducer.</b> Figure 3 shows a recent case [23]. "
             "<font face='Helvetica' size='7'>(1)</font> A user reported a null-pointer dereference, and the developer asked whether it was reproducible. "
             "<font face='Helvetica' size='7'>(2)</font> The user could only describe the symptoms (<font face='Courier'>pick_task_fair</font> crashes more often) and could not reproduce it outside production.")
f.addFromList([Preformatted(code, ParagraphStyle("code", fontName="Courier-Bold", fontSize=7.5, leading=9.2)),
               Paragraph("<b>Figure 14:</b> Driver pseudocode to reproduce Bug #2 in Figure 3. We discuss the driver program in more detail in Table 4.", cap),
               Paragraph(para_circ, body),
               Paragraph("<b>Kernel subsystems.</b> kSTEP includes a set of functions that interact with other kernel subsystems, for example, to create cgroups or kthreads. Since drivers run inside a kernel module, they can also call <i>any exported kernel function</i>. This direct access allows fine-grained control over kernel events.", body),
               Paragraph("<b>Scheduler ticks.</b> Scheduler state evolves with every timer tick, so time-sensitive bugs require controlling when ticks occur relative to other events.", body)], c)
# 右欄：窄欄表格 + 斜體框 + 粗體引導段落
rows = [["Type", "Description"], ["Crash/Hang", "Kernel becomes unusable or makes no progress"], ["Sched Attr", "Violation of sched attribute guarantees (e.g., CPU affinity)"],
        ["Trace", "The scheduler's trace records incorrect values"], ["Task State", "Invalid state (e.g., runnable task missing from all queues)"],
        ["Hotplug", "CPUs fail to online/offline (e.g., task remains on offline CPU)"], ["Starvation", "Starvation occurs in starvation-free scheduler classes"],
        ["Return Val", "Functions exposed to other subsystems return wrong values"], ["Config", "Feature-config violation (e.g., enabled feature not used)"]]
t = Table(rows, colWidths=[50, 186])
t.setStyle(TableStyle([("FONT", (0, 0), (-1, -1), "Times-Roman", 7.5), ("FONT", (0, 0), (-1, 0), "Times-Bold", 7.5),
                       ("LINEABOVE", (0, 0), (-1, 0), 0.8, "black"), ("LINEBELOW", (0, 0), (-1, 0), 0.5, "black"), ("LINEBELOW", (0, -1), (-1, -1), 0.8, "black"),
                       ("TOPPADDING", (0, 0), (-1, -1), 0.3), ("BOTTOMPADDING", (0, 0), (-1, -1), 0.3), ("LEFTPADDING", (0, 0), (-1, -1), 1), ("RIGHTPADDING", (0, 0), (-1, -1), 1)]))
box = Table([[Paragraph("<i>Finding 2: 45% of bugs hidden for years, 5% over a decade.</i>", body)]], colWidths=[CW])
box.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.6, "black")]))
f2 = Frame(R, 60, CW, H - 190, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
f2.addFromList([t, Paragraph("<b>Table 2:</b> Categories of bug observability and consequences.", cap),
                Paragraph("year, and 5% survive for more than a decade. These bugs often stay hidden because they require specific hardware topologies or unusual workloads that standard benchmarks never hit.", body),
                box,
                Paragraph("<b>Backport.</b> Figure 6 shows how scheduler bug fixes propagate from mainline Linux to Long-Term Support (LTS) branches. Each cell shows how a version handles a fix.", body)], c)
c.save()
