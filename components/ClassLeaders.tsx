import Link from "next/link";
import { SchoolName } from "./School";
import { classRankLabel, type ClassTable } from "@/lib/classMovement";
export function ClassLeaders({ table }: { table?: ClassTable }) {
  if (!table?.rows.length) return null;
  return (
    <section className="gd-classes" aria-label="Top user recruiting classes">
      <h3>
        Top {table.rows.length} user classes · Week {table.week}
      </h3>
      <p>
        National rank and change since last week.
        {table.rows.some((r) => r.change === null)
          ? " A dash means no prior rank is available."
          : ""}
      </p>
      <ol>
        {table.rows.map((row) => (
          <li key={row.name}>
            <Link
              href={
                "/teams?school=" + encodeURIComponent(row.name) + "#recruits"
              }
            >
              <SchoolName name={row.name} size={22} />
              <strong data-trend={Math.sign(row.change ?? 0)}>
                {classRankLabel(row)}
              </strong>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
