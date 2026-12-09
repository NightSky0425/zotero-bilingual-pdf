# 重現 IEEE 論文：藍色小型大寫標題、首字放大、符號定義清單（斜體＋下標）、頁尾、右欄參考文獻
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, Frame
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.colors import HexColor
W, H = letter
BLUE = HexColor("#1f4e9a")
body = ParagraphStyle("b", fontName="Times-Roman", fontSize=10, leading=12, alignment=4, firstLineIndent=10)
L, R, CW = 45, W / 2 + 8, W / 2 - 53
c = canvas.Canvas("sample4.pdf", pagesize=letter)

def smallcaps(x, y, text, size=10.5, color=BLUE, center=False):
    # 小型大寫：每個單字第一個字母大、其餘小一號
    parts = []
    for w in text.split(" "):
        if w[0].isalpha():
            parts.append((w[0], size)); parts.append((w[1:].upper(), size * 0.78))
        else:
            parts.append((w, size))
        parts.append((" ", size))
    tw = sum(c.stringWidth(t, "Times-Roman", s) for t, s in parts)
    if center: x = x - tw / 2
    c.setFillColor(color)
    for t, s in parts:
        c.setFont("Times-Roman", s); c.drawString(x, y, t); x += c.stringWidth(t, "Times-Roman", s)
    c.setFillColor("black")

def footer():
    c.setFont("Helvetica", 7.5)
    c.drawString(L, H - 30, "10260"); c.drawCentredString(W / 2, H - 30, "IEEE TRANSACTIONS ON INDUSTRIAL INFORMATICS, VOL. 22, NO. 11, NOVEMBER 2026")

# ---- 第 1 頁
footer()
smallcaps(L + CW / 2, H - 70, "I. Introduction", center=True)
c.setFont("Times-Roman", 26); c.drawString(L, H - 104, "S")
c.setFont("Times-Roman", 10)
c.drawString(L + 18, H - 86, "CHEDULING optimization is ubiquitous in manufacturing")
c.drawString(L + 18, H - 98, "shops [1], [2], [3]. It plays an essential role in production")
f = Frame(L, 60, CW, H - 172, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
f.addFromList([Paragraph("planning, decision-making, and resource allocation. Extensive studies have developed various scheduling optimization methods, including exact methods, heuristics, metaheuristics, and deep reinforcement learning. " * 3, ParagraphStyle("b0", parent=body, firstLineIndent=0))], c)
smallcaps(R + CW / 2, H - 70, "III. Problem Formulation", center=True)
it = lambda t: f"<i>{t}</i>"
defs = [("1) " + it("Indices") + ":", ""),
        (f"{it('J')}<sub>{it('i')}</sub>: {it('i')}th job.", ""),
        (f"{it('P')}<sub>{it('p')}</sub>: {it('p')}th product.", ""),
        (f"{it('O')}<sub>{it('i,j')}</sub> : Operation of job {it('i')} at {it('j')}th stage.", ""),
        (f"{it('n')}: Total number of jobs.", ""),
        (f"{it('t')}<sub>{it('i,j')}</sub> : Processing time of {it('O')}<sub>{it('i,j')}</sub>.", ""),
        (f"{it('t')}<sub>{it('p')}</sub>: Assembly time of product {it('p')}.", ""),
        (f"{it('a')}<sub>{it('p')}</sub>: Assembly area of product {it('p')}.", ""),
        (f"{it('A')}: Maximum available area in assembly shop.", "")]
lst = ParagraphStyle("l", parent=body, firstLineIndent=0, leftIndent=8, alignment=0)
f2 = Frame(R, 60, CW, H - 160, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
f2.addFromList([Paragraph("All the notations of AJSP/BP are given below.", lst)] + [Paragraph(d, lst) for d, _ in defs] +
               [Paragraph("As illustrated in Fig. 2, AJSP/BP is characterized by a production stage followed by an assembly stage. Each product requires an assembly time " + it("t") + "<sub>" + it("p") + "</sub> and occupies an assembly area " + it("a") + "<sub>" + it("p") + "</sub>. Products can be assembled simultaneously in the assembly shop.", body)], c)
c.showPage()
# ---- 第 2 頁：左欄結論、右欄參考文獻
footer()
smallcaps(L + CW / 2, H - 70, "VI. Conclusion and Future Research", center=True)
f = Frame(L, 60, CW, H - 160, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
f.addFromList([Paragraph("This article proposes an LCLS for a nontypical shop scheduling problem termed AJSP/BP. AJSP/BP couples job shop production with assembly operations under bin-packing constraints, making it more representative of complex real-world scheduling scenarios. " * 3, body)], c)
smallcaps(R + CW / 2, H - 70, "References", center=True)
ref = ParagraphStyle("r", fontName="Times-Roman", fontSize=8, leading=9.5, leftIndent=14, firstLineIndent=-14)
f2 = Frame(R, 60, CW, H - 160, showBoundary=0, leftPadding=0, rightPadding=0, topPadding=0)
f2.addFromList([Paragraph(f"[{k}] F. Yu, L. Gao, and X. Li, “Automated scheduling heuristic generation and evaluation via large language model,” <i>IEEE Trans. Evol. Comput.</i>, 2026.", ref) for k in range(1, 9)], c)
c.save()
