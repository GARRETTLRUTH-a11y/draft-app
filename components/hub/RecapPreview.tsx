import type { RecapCard } from "@/lib/sportsCenterCard";
import "./recap.css";
export function RecapPreview({ card }: { card: RecapCard }) {
  return (
    <div className="gen-recap" aria-label="SportsCenter Discord preview">
      <a href={card.url} target="_blank" rel="noopener noreferrer">
        {card.title}
      </a>
      <div>{card.description}</div>
      {card.fields.map((field) => (
        <div key={field.name}>
          <span>{field.name}</span>
          {field.value}
        </div>
      ))}
      <footer>{card.footer.text}</footer>
    </div>
  );
}
