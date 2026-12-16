// Love og bekendtgørelser, der allerede ligger i grundmappen eller en temamappe.
// En ændringslov står ikke her. Den afløses ikke. Det gør lovbekendtgørelsen eller bekendtgørelsen.
export type StatuteEntry = {
  id: string;
  name: string;
  year: number;
  number: number;
  pdfFileName: string;
};

export const STATUTE_LIST: StatuteEntry[] = [
  {
    id: "miljoevurderingsloven",
    name: "Miljøvurderingsloven",
    year: 2023,
    number: 4,
    pdfFileName: "miljoevurderingsloven-lbk-4-2023.pdf",
  },
  {
    id: "miljoevurderingsbekendtgoerelsen",
    name: "Miljøvurderingsbekendtgørelsen",
    year: 2024,
    number: 1608,
    pdfFileName: "miljoevurderingsbekendtgoerelsen-bek-1608-2024.pdf",
  },
  {
    id: "planloven",
    name: "Planloven",
    year: 2024,
    number: 223,
    pdfFileName: "planloven-lbk-223-2024.pdf",
  },
  {
    id: "naturbeskyttelsesloven",
    name: "Naturbeskyttelsesloven",
    year: 2024,
    number: 927,
    pdfFileName: "naturbeskyttelsesloven-lbk-927-2024.pdf",
  },
  {
    id: "habitatbekendtgoerelsen",
    name: "Habitatbekendtgørelsen",
    year: 2023,
    number: 1098,
    pdfFileName: "Habitatbekendtgørelse uden kortbilag.pdf",
  },
  {
    id: "artsfredningsbekendtgoerelsen",
    name: "Artsfredningsbekendtgørelsen",
    year: 2021,
    number: 521,
    pdfFileName: "artsfredningsbekendtgoerelsen-bek-521-2021.pdf",
  },
  {
    id: "forvaltningsloven",
    name: "Forvaltningsloven",
    year: 2014,
    number: 433,
    pdfFileName: "forvaltningsloven-lbk-433-2014.pdf",
  },
  {
    id: "offentlighedsloven",
    name: "Offentlighedsloven",
    year: 2020,
    number: 145,
    pdfFileName: "offentlighedsloven-lbk-145-2020.pdf",
  },
  {
    id: "miljoeoplysningsloven",
    name: "Miljøoplysningsloven",
    year: 2017,
    number: 980,
    pdfFileName: "miljoeoplysningsloven-lbk-980-2017.pdf",
  },
];
