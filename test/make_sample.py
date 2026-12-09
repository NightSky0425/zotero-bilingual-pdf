from reportlab.lib.pagesizes import letter
from reportlab.platypus import BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, FrameBreak, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.units import inch
ss = getSampleStyleSheet()
body = ParagraphStyle('b', parent=ss['BodyText'], fontName='Times-Roman', fontSize=9, leading=11, alignment=4, firstLineIndent=10)
title = ParagraphStyle('t', parent=ss['Title'], fontName='Helvetica-Bold', fontSize=16, leading=19, alignment=0)
head = ParagraphStyle('h', parent=body, fontName='Helvetica-Bold', fontSize=9, firstLineIndent=0, spaceBefore=6)
abs_ = ParagraphStyle('a', parent=body, fontName='Helvetica', fontSize=8, leading=10, firstLineIndent=0)
W,H = letter
def deco(c, d):
    c.saveState(); c.setFont('Helvetica',6); c.translate(20,200); c.rotate(90)
    c.drawString(0,0,'Downloaded via SOME UNIVERSITY on October 4, 2022 at 13:16:27 (UTC).'); c.restoreState()
    c.setFont('Helvetica',7); c.drawString(54, 30, 'ACS Publications   (c) 2022 American Chemical Society   34513')
doc = BaseDocTemplate('sample.pdf', pagesize=letter)
top = Frame(54, H-330, W-108, 290, id='top')
l = Frame(54, 50, (W-108)/2-8, H-390, id='l'); r = Frame(W/2+8, 50, (W-108)/2-8, H-390, id='r')
l2 = Frame(54, 50, (W-108)/2-8, H-100, id='l2'); r2 = Frame(W/2+8, 50, (W-108)/2-8, H-100, id='r2')
doc.addPageTemplates([PageTemplate('first',[top,l,r],onPage=deco), PageTemplate('later',[l2,r2],onPage=deco)])
from reportlab.platypus import NextPageTemplate
abstract = ("<b>ABSTRACT:</b> Lab-grown bovine meat analogues are emerging alternatives to animal sacrifices for cultured meat production. "
 "The most challenging aspect of the production process is the rapid proliferation of cells and establishment of the desired 3D structure for mass production. "
 "In this study, we developed a direct ink writing-based 3D-bioprinted meat culture platform composed of 6% (w/v) alginate and 4% (w/v) gelatin (Alg/Gel)-based hydrogel scaffolds supplemented with naturally derived protein hydrolysates (PHs; 10%).")
t = Table([[Paragraph(abstract, abs_)]], colWidths=[W-108])
t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),colors.HexColor('#dbeaf7')),('BOX',(0,0),(-1,-1),0.5,colors.HexColor('#7aa6d1'))]))
paras = ["Bovine meat (beef) production is one of the most demanding businesses in the 21st century owing to the global population increase, which is expected to reach 9&#8211;10 billion by 2050.<super>1</super> Global meat consumption has increased over time in certain regions of the world, including Asia and Latin America.",
 "In contrast, some countries, such as Europe and North America, have exhibited relatively stable or slightly decreasing meat consumption patterns over the past few years.<super>2</super> To fulfill the increased demand of meat, traditional livestock-based meat production will require additional resources, such as water, crops, and land; however, these resources are already largely consumed by humans.<super>3,4</super>",
 "Cultured meat is an effective alternative to reduce global climate change and provide a sustainable environment. The key advantages of cultured meat production involve three factors: sustainability, animal welfare, and human health."]
story = [NextPageTemplate('later'), Paragraph('Bioengineered Lab-Grown Meat-like Constructs through 3D Bioprinting of Antioxidative Protein Hydrolysates', title),
 Paragraph('Sayan Deb Dutta, Keya Ganguly, Min-Soo Jeong, Dinesh K. Patel, and Ki-Taek Lim*', ParagraphStyle('au', parent=body, firstLineIndent=0, fontSize=10)), Spacer(1,8), t, FrameBreak(),
 Paragraph('1. INTRODUCTION', head)] + [Paragraph(p, body) for p in paras*3] + [Paragraph('2. MATERIALS AND METHODS', head)] + [Paragraph(p, body) for p in paras*6] + [Paragraph('REFERENCES', head), Paragraph('(1) Smith, J. Meat. Nature 2020, 1, 1-10.', body)]
doc.build(story)
