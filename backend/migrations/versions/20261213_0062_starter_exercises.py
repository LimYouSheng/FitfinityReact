"""Initialize a completely empty exercise library once. Existing records are authoritative."""

from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "20261213_0062"
down_revision = "20261213_0061"
branch_labels = None
depends_on = None

# Freeze the starting names here. Later simulator changes must not rewrite migration history.
STARTERS = (
    ("Full Body", "Dumbbell renegade row"),
    ("Full Body", "Dumbbell Push and Press or a handle grips ball and Vipr"),
    ("Full Body", "RDL to bent over row with dumbbell and barbell and Vipr"),
    ("Full Body", "Cable wood chop"),
    ("Full Body", "Alternating back lunges to bicep curl with dumbbell or Vipr or barbell"),
    ("Upper Body", "Smith chest press"),
    ("Upper Body", "Smith incline shoulder press"),
    ("Upper Body", "Smith bent over row"),
    ("Upper Body", "LPD"),
    ("Upper Body", "Seated row"),
    ("Upper Body", "Assisted pull up"),
    ("Upper Body", "DB chest press (incline bench and flat bench)"),
    ("Upper Body", "DB shoulder press (incline bench and flat bench)"),
    ("Upper Body", "DB or cable bicep curls both or single arm"),
    ("Upper Body", "DB or cable lateral raise both or single arm"),
    ("Upper Body", "Single arm LPD"),
    ("Upper Body", "Single arm row"),
    ("Upper Body", "Alternating DB chest press both or single arm"),
    ("Upper Body", "Alternating DB shoulder press both or single arm"),
    ("Upper Body", "Single arm DB row"),
    ("Upper Body", "DB or Cable alternating front raise"),
    ("Core", "Upper core"),
    ("Core", "Lower core"),
    ("Core", "Obliques"),
    ("Core", "Lower back"),
    ("Lower Body", "Leg press"),
    ("Lower Body", "Smith back squat"),
    ("Lower Body", "Smith deadlift"),
    ("Lower Body", "Smith RDL"),
    ("Lower Body", "Barbell RDL and Barbell conventional DL"),
    ("Lower Body", "DB or KB Sumo Squat"),
    ("Lower Body", "Leg extension"),
    ("Lower Body", "DB Goblet squat"),
    ("Single Leg", "Static lunge with DB and with Smith"),
    ("Single Leg", "Single leg extension"),
    ("Single Leg", "Alternating back lunge with dumbbell and with smith"),
    ("Single Leg", "Side lunges with DB or KB"),
    ("Single Leg", "Step up alternating with DB"),
    ("Single Leg", "Walking lunges"),
    ("Single Leg", "Curtsey lunges"),
    ("Cardio", "Wall Ball"),
    ("Cardio", "Alternating slam ball"),
    ("Cardio", "Miniband side walk to star jump"),
    ("Cardio", "Bench jump or Box jump"),
    ("Cardio", "Fanbike interval"),
    ("Cardio", "KB swing"),
    ("Cardio", "TRX Mountain climber"),
    ("Cardio", "Bodyweight cardio"),
    ("Cardio", "Battle Ropes"),
)


def upgrade():
    connection = op.get_bind()
    # Serialize the empty check with concurrent writers, while allowing ordinary reads.
    connection.execute(sa.text("LOCK TABLE exercises IN SHARE ROW EXCLUSIVE MODE"))
    if connection.scalar(sa.text("SELECT EXISTS (SELECT 1 FROM exercises)")):
        return

    # Inserts in one transaction share created_at. The catalogue breaks ties by id.
    ids = sorted(uuid4() for _ in STARTERS)
    connection.execute(
        sa.text("INSERT INTO exercises (id, category, name) VALUES (:id, :category, :name)"),
        [
            {"id": key, "category": category, "name": name}
            for key, (category, name) in zip(ids, STARTERS, strict=True)
        ],
    )


def downgrade():
    # Library records belong to the Owner immediately. Preserve versions and plan references.
    pass
