# *****************************************************************************
# Author:        Dillon Simeone
# Assignment:    Lab 10
# Date:          12/04/2026
# Description:   Fetches name popularity data from the NAMES database into a
#                pandas DataFrame, processes yearly percentages and a rolling
#                average, and plots the trends with matplotlib.
# Inputs:        name, gender (M or F)
# Output:        Summary statistics in console and a line plot of popularity
# Sources:       Lab 10 instructions, Lab 9 Database.py
# *****************************************************************************
import warnings
import matplotlib.pyplot as plt
import pandas as pd
import pymssql


def print_welcome():
    """Display a welcome banner explaining how the program works."""
    print("=" * 60)
    print("         US Name Popularity Analyzer (NAMES Database)")
    print("=" * 60)
    print("Enter a first name and gender to view its popularity trend")
    print("over time, including a 5-year smoothed rolling average.\n")


def get_user_input():
    """Prompt the user for a valid name and gender."""
    while True:
        name = input("Enter a first name (e.g., Mary, Michael): ").strip()
        if name:
            break
        print("Name cannot be empty. Please try again.\n")

    while True:
        gender = input("Enter gender (M or F): ").strip().upper()
        if gender in ("M", "F"):
            break
        print("Invalid input. Please enter 'M' or 'F'.\n")

    return name, gender


def fetch_name_data(name, gender):
    """Query the NAMES database and return results as a pandas DataFrame."""
    sql = """
        SELECT Year, NameCount, Total
        FROM all_data
        WHERE Name = %s AND Gender = %s
        ORDER BY Year;
    """
    conn = pymssql.connect(
        server="cisdbss.pcc.edu",
        database="NAMES",
        user="275student",
        password="275student",
    )
    try:
        # stop pandas warning when using pymssql directly, this was annoying to hunt down.
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            df = pd.read_sql(sql, conn, params=(name, gender))
    finally:
        conn.close()

    return df


def process_data(df):
    """Clean types and add percentage and 5-year rolling average columns."""
    df["Year"] = df["Year"].astype(int)
    df["Percentage"] = (df["NameCount"] / df["Total"]) * 100
    df["SmoothedPct"] = df["Percentage"].rolling(window=5, min_periods=1).mean()
    return df


def plot_trends(df, name, gender):
    """Plot yearly percentage and smoothed trend using matplotlib."""
    plt.figure(figsize=(10, 5))
    plt.plot(df["Year"], df["Percentage"], alpha=0.5, label="Yearly Percentage")
    plt.plot(
        df["Year"],
        df["SmoothedPct"],
        linewidth=2,
        label="5-Year Rolling Average",
    )

    plt.title(f"Popularity of '{name}' ({gender}) Over Time")
    plt.xlabel("Year")
    plt.ylabel("Percentage of Births (%)")
    plt.legend()
    plt.grid(True, linestyle="--", alpha=0.5)
    plt.tight_layout()
    plt.show()


def main():
    print_welcome()

    while True:
        name, gender = get_user_input()
        print(f"\nFetching data for '{name}' ({gender})...")
        df = fetch_name_data(name, gender)

        if df.empty:
            print(f"No records found for '{name}' ({gender}). Try another.\n")
            continue

        df = process_data(df)
        peak_row = df.loc[df["Percentage"].idxmax()]

        print(f"Found {len(df)} years of data ({df['Year'].min()}-{df['Year'].max()}).")
        print(
            f"Peak popularity: {int(peak_row['Year'])} "
            f"({peak_row['Percentage']:.3f}% of {gender} births)."
        )
        print("Displaying chart... Close the plot window to continue.\n")

        plot_trends(df, name, gender)

        again = input("Analyze another name? (y/n): ").strip().lower()
        print()
        if again != "y":
            print("Goodbye!")
            break


if __name__ == "__main__":
    main()
